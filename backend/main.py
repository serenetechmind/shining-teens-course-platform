import json
import os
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
    videos: dict[str, Video] = Field(default_factory=dict, max_length=60)

def user_id(authorization: str = Header("")) -> str:
    try:
        return auth.verify_id_token(authorization.removeprefix("Bearer "))["uid"]
    except Exception:
        raise HTTPException(401, "Please sign in again")

@app.get("/api/progress")
def read(uid: str = Depends(user_id)):
    return db.collection("progress").document(uid).get().to_dict() or {}

@app.patch("/api/progress")
def write(patch: Patch, uid: str = Depends(user_id)):
    data = {k: v for k, v in patch.model_dump(exclude_none=True).items() if v != {}}
    if data:
        db.collection("progress").document(uid).set(data, merge=True)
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
    people = [{"id": d.id, **d.to_dict()} for d in found if d.id != uid]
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
    if not chat or "status" not in chat:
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
    member_chat(cid, uid)
    db.collection("reports").add({"chat": cid, "by": uid, "reason": body.reason, "at": now()})
    return {"ok": True}
