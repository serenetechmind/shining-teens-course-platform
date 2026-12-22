import json
import os

import firebase_admin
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
                   allow_methods=["GET", "PATCH"], allow_headers=["Authorization", "Content-Type"])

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

