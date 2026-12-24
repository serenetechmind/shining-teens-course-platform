import json
import os
import re
import time

import firebase_admin
from google.api_core.exceptions import AlreadyExists
from google.cloud.firestore_v1.base_query import FieldFilter
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth, credentials, firestore
from pydantic import BaseModel, Field

key = os.getenv("FIREBASE_SERVICE_ACCOUNT")
if not key:
    raise RuntimeError("Set the FIREBASE_SERVICE_ACCOUNT environment variable to the service account JSON")
firebase_admin.initialize_app(credentials.Certificate(json.loads(key)))
db = firestore.client()
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(","),
                   allow_methods=["GET", "PATCH", "POST"], allow_headers=["Authorization", "Content-Type"])

class Video(BaseModel):
    seen: list[int] = Field(max_length=5000)  # watched 10-second blocks
    total: int = Field(ge=1, le=5000)

class Patch(BaseModel):
    name: str | None = Field(None, max_length=40)
    consent: bool | None = None
    onboarded: bool | None = None
    track: int | None = Field(None, ge=0, le=8)
    start: str | None = Field(None, max_length=10)
    done: dict[str, bool] = Field(default_factory=dict, max_length=200)
    links: dict[str, str] = Field(default_factory=dict, max_length=50)
    days: dict[str, bool] = Field(default_factory=dict, max_length=400)
    videos: dict[str, Video] = Field(default_factory=dict, max_length=60)

_banned = {"at": 0.0, "ids": set()}

def banned() -> set:
    if time.time() - _banned["at"] > 60:
        _banned.update(at=time.time(), ids={d.id for d in db.collection("banned").stream()})
    return _banned["ids"]

def user_id(authorization: str = Header("")) -> str:
    try:
        uid = auth.verify_id_token(authorization.removeprefix("Bearer "))["uid"]
    except Exception:
        raise HTTPException(401, "Please sign in again")
    if uid in banned():
        raise HTTPException(403, "This account has been suspended")
    return uid

def complete(done: dict, t: int) -> bool:
    return all(done.get(f"{t}w{i}") for i in range(12)) and all(done.get(f"{t}c{i}") for i in range(3))

def enforce(data: dict, old: dict) -> dict:
    """Weeks unlock in order, completion is final, and a course must be finished before another starts."""
    done, accepted = dict(old.get("done", {})), {}
    current = old.get("track", 0)
    wanted = data.get("track", current)
    keys = [(int(x[1]), x[2], int(x[3]), k) for k, v in data.get("done", {}).items()
            if v and (x := re.fullmatch(r"([0-8])([wc])(\d{1,2})", k))]
    for t, kind, i, k in sorted(keys, key=lambda x: (x[0], x[1] != "w", x[2])):
        if t in (current, wanted) and (kind == "c" or i == 0 or done.get(f"{t}w{i - 1}")):
            done[k] = accepted[k] = True
    data["done"] = accepted
    if old.get("onboarded") and wanted != current:
        others = ({current} | {int(k[0]) for k in done}) - {wanted}
        if not (complete(done, wanted) or all(complete(done, t) for t in others)):
            data.pop("track")
    return data

@app.get("/api/progress")
def read(uid: str = Depends(user_id)):
    return db.collection("progress").document(uid).get().to_dict() or {}

@app.patch("/api/progress")
def write(patch: Patch, uid: str = Depends(user_id)):
    data = {k: v for k, v in patch.model_dump(exclude_none=True).items() if v != {}}
    ref = db.collection("progress").document(uid)
    if "done" in data or "track" in data:
        data = enforce(data, ref.get().to_dict() or {})
    data = {k: v for k, v in data.items() if v != {}}
    if data:
        ref.set(data, merge=True)
    return {"ok": True}



# ---- Messaging: only the backend reads or writes chats ----
class NewChat(BaseModel):
    uid: str = Field(pattern=r"^[A-Za-z0-9]{1,128}$")

class Answer(BaseModel):
    accept: bool

class Message(BaseModel):
    id: str = Field(pattern=r"^[\w-]{8,64}$")
    text: str = Field(min_length=1, max_length=2000)

class Block(BaseModel):
    blocked: bool

class Report(BaseModel):
    reason: str = Field(min_length=3, max_length=500)

def now() -> int:
    return int(time.time() * 1000)

def member_chat(cid: str, uid: str):
    ref = db.collection("chats").document(cid)
    chat = ref.get().to_dict()
    if not chat or uid not in chat["members"]:
        raise HTTPException(404, "Chat not found")
    return ref, chat

def view(cid: str, chat: dict, uid: str):
    other = next(m for m in chat["members"] if m != uid)
    status = chat.get("status")
    return {"id": cid, "other": other, "name": chat["names"][other], "last": chat.get("last", ""),
            "updated": chat["updated"], "blocked": uid in chat.get("blocked_by", []), "status": status,
            "incoming": status == "pending" and chat.get("requested_by") != uid}

@app.get("/api/users")
def users(uid: str = Depends(user_id)):
    found = db.collection("progress").where(filter=FieldFilter("onboarded", "==", True)).select(["name", "track"]).limit(500).stream()
    people = [{"id": d.id, **d.to_dict()} for d in found if d.id != uid and d.id not in banned()]
    return sorted(people, key=lambda p: (p.get("name") or "").lower())

@app.post("/api/chats")
def request_chat(body: NewChat, uid: str = Depends(user_id)):
    profile = lambda u: db.collection("progress").document(u).get().to_dict() or {}
    me, them = profile(uid), profile(body.uid)
    if body.uid == uid or not me.get("onboarded") or not them.get("onboarded"):
        raise HTTPException(400, "You can't send a request to this account")
    cid = "_".join(sorted([uid, body.uid]))
    ref = db.collection("chats").document(cid)
    chat = ref.get().to_dict()
    if not chat or chat.get("status") in (None, "declined"):
        chat = {"members": [uid, body.uid], "names": {uid: me.get("name") or "Learner", body.uid: them.get("name") or "Learner"},
                "status": "pending", "requested_by": uid, "updated": now(), "blocked_by": (chat or {}).get("blocked_by", [])}
        ref.set(chat)
    return view(cid, chat, uid)

@app.post("/api/chats/{cid}/respond")
def respond(cid: str, body: Answer, uid: str = Depends(user_id)):
    ref, chat = member_chat(cid, uid)
    if chat.get("status") != "pending" or chat.get("requested_by") == uid:
        raise HTTPException(403, "There is no request for you to answer")
    ref.update({"status": "accepted" if body.accept else "declined", "updated": now()})
    return {"ok": True}

@app.get("/api/chats")
def chats(uid: str = Depends(user_id)):
    found = db.collection("chats").where(filter=FieldFilter("members", "array_contains", uid)).stream()
    return sorted((view(d.id, d.to_dict(), uid) for d in found), key=lambda c: -c["updated"])

@app.get("/api/chats/{cid}/messages")
def messages(cid: str, after: int = 0, uid: str = Depends(user_id)):
    ref, _ = member_chat(cid, uid)
    query = ref.collection("messages").where(filter=FieldFilter("at", ">=", after))
    found = query.order_by("at", direction=firestore.Query.DESCENDING).limit(100).stream()
    return [{"id": d.id, "mine": d.get("sender") == uid, "text": d.get("text"), "at": d.get("at")} for d in found][::-1]

@app.post("/api/chats/{cid}/messages")
def send(cid: str, body: Message, uid: str = Depends(user_id)):
    ref, chat = member_chat(cid, uid)
    if chat.get("status") != "accepted":
        raise HTTPException(403, "The message request has not been accepted")
    if chat.get("blocked_by"):
        raise HTTPException(403, "Messaging is blocked in this chat")
    at = now()
    try:
        ref.collection("messages").document(body.id).create({"sender": uid, "text": body.text, "at": at})
        ref.update({"last": body.text[:80], "updated": at})
    except AlreadyExists:
        pass  # a retry of a message that already arrived
    return {"at": at}

@app.post("/api/chats/{cid}/block")
def block(cid: str, body: Block, uid: str = Depends(user_id)):
    ref, _ = member_chat(cid, uid)
    change = firestore.ArrayUnion([uid]) if body.blocked else firestore.ArrayRemove([uid])
    ref.update({"blocked_by": change})
    return {"ok": True}

@app.post("/api/chats/{cid}/report")
def report(cid: str, body: Report, uid: str = Depends(user_id)):
    chat_members = member_chat(cid, uid)[1]["members"]
    other = next(x for x in chat_members if x != uid)
    return add_report(uid, body.reason, chat=cid, user=other)


# ---- Reports, ads and admin ----
class Ad(BaseModel):
    advertiser: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=60)
    text: str = Field(max_length=140)
    url: str = Field(pattern=r"^https://", max_length=500)
    image: str = Field("", pattern=r"^(data:image/jpeg;base64,[A-Za-z0-9+/=]+)?$", max_length=80_000)  # small, resized in the browser

class Active(BaseModel):
    active: bool

class Ban(BaseModel):
    banned: bool

def add_report(uid: str, reason: str, **target):
    db.collection("reports").add({"by": uid, "reason": reason, "at": now(), "open": True, **target})
    return {"ok": True}

def admin_id(uid: str = Depends(user_id)) -> str:
    if uid not in os.getenv("ADMIN_UIDS", "").split(","):
        raise HTTPException(403, "Admins only")
    return uid

def rows(query):
    return [{"id": d.id, **d.to_dict()} for d in query.stream()]

@app.post("/api/users/{other}/report")
def report_user(other: str, body: Report, uid: str = Depends(user_id)):
    return add_report(uid, body.reason, user=other)

@app.get("/api/ads")
def ads(uid: str = Depends(user_id)):
    return rows(db.collection("ads").where(filter=FieldFilter("active", "==", True)).limit(20))

@app.post("/api/ads/{ad}/report")
def report_ad(ad: str, body: Report, uid: str = Depends(user_id)):
    return add_report(uid, body.reason, ad=ad)

@app.get("/api/admin")
def overview(uid: str = Depends(admin_id)):
    people = rows(db.collection("progress").select(["name", "track", "onboarded"]).limit(1000))
    reports = rows(db.collection("reports").where(filter=FieldFilter("open", "==", True)).limit(100))
    return {"people": people, "reports": reports, "ads": rows(db.collection("ads")), "banned": list(banned())}

@app.get("/api/admin/chats/{cid}")
def reported_chat(cid: str, uid: str = Depends(admin_id)):
    if not rows(db.collection("reports").where(filter=FieldFilter("chat", "==", cid)).limit(1)):
        raise HTTPException(403, "Only reported chats can be viewed")
    query = db.collection("chats").document(cid).collection("messages")
    return rows(query.order_by("at", direction=firestore.Query.DESCENDING).limit(20))[::-1]

@app.post("/api/admin/reports/{report_id}/resolve")
def resolve(report_id: str, uid: str = Depends(admin_id)):
    db.collection("reports").document(report_id).update({"open": False})
    return {"ok": True}

@app.post("/api/admin/users/{other}/ban")
def ban(other: str, body: Ban, uid: str = Depends(admin_id)):
    ref = db.collection("banned").document(other)
    ref.set({"by": uid, "at": now()}) if body.banned else ref.delete()
    auth.update_user(other, disabled=body.banned)
    _banned["at"] = 0
    return {"ok": True}

@app.post("/api/admin/ads")
def create_ad(body: Ad, uid: str = Depends(admin_id)):
    db.collection("ads").add({**body.model_dump(), "active": True})
    return {"ok": True}

@app.post("/api/admin/ads/{ad}")
def toggle_ad(ad: str, body: Active, uid: str = Depends(admin_id)):
    db.collection("ads").document(ad).update({"active": body.active})
    return {"ok": True}
