import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..library import starter_photos
from ..models import DEFAULT_SECTIONS, Cafe, User
from ..security import current_user, hash_password, make_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

RESERVED = {"admin", "staff", "api", "login", "signup", "c", "assets", "demo"}


class SignupIn(BaseModel):
    cafe_name: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(default=None, max_length=60)
    owner_name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:60] or "cafe"


def unique_slug(db: Session, wanted: str) -> str:
    base = slugify(wanted)
    if base in RESERVED:
        base = f"{base}-cafe"
    slug, n = base, 2
    while db.scalar(select(Cafe.id).where(Cafe.slug == slug)):
        slug, n = f"{base}-{n}", n + 1
    return slug


def session_payload(user: User, cafe: Cafe) -> dict:
    return {
        "token": make_token(user),
        "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role},
        "cafe": {"id": cafe.id, "name": cafe.name, "slug": cafe.slug, "theme": cafe.theme},
    }


@router.post("/signup")
def signup(data: SignupIn, db: Session = Depends(get_db)) -> dict:
    email = data.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists. Log in instead.")
    if data.slug and slugify(data.slug) != data.slug.strip().lower():
        raise HTTPException(422, "Use only lowercase letters, numbers and dashes in the web address.")
    if data.slug and db.scalar(select(Cafe.id).where(Cafe.slug == data.slug.strip().lower())):
        raise HTTPException(409, "That web address is taken. Try another.")
    hero, story = starter_photos()
    cafe = Cafe(name=data.cafe_name.strip(), slug=unique_slug(db, data.slug or data.cafe_name),
                hero_photos=hero, story_photos=story, sections=list(DEFAULT_SECTIONS))
    db.add(cafe)
    db.flush()
    user = User(
        cafe_id=cafe.id, name=data.owner_name.strip(), email=email,
        password_hash=hash_password(data.password), role="admin", job_title="Owner",
    )
    db.add(user)
    db.commit()
    return session_payload(user, cafe)


@router.post("/login")
def login(data: LoginIn, db: Session = Depends(get_db)) -> dict:
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "That email and password don't match.")
    if not user.active:
        raise HTTPException(403, "This account has been turned off by your cafe's admin.")
    return session_payload(user, db.get(Cafe, user.cafe_id))


@router.get("/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    return {
        "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role},
        "cafe": {"id": cafe.id, "name": cafe.name, "slug": cafe.slug, "theme": cafe.theme},
    }
