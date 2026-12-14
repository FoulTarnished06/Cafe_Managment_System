"""Guests' own accounts at a cafe. With an account a guest books a table or orders for pickup without paying
ahead, and sees their bookings and orders in one place. Without one they can still book, but pay when they book."""
import jwt
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Cafe, Customer, Order, Reservation
from ..security import bearer, decode_token, hash_password, make_customer_token, verify_password
from ..serialize import order_out, reservation_out

router = APIRouter(prefix="/api/public/cafes/{slug}/account", tags=["customers"])


def _cafe(db: Session, slug: str) -> Cafe:
    cafe = db.scalar(select(Cafe).where(Cafe.slug == slug))
    if not cafe:
        raise HTTPException(404, "There's no cafe at this address.")
    return cafe


def optional_customer(slug: str, creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                      db: Session = Depends(get_db)) -> Customer | None:
    """The guest logged in at this cafe, or None. A staff login or another cafe's guest login counts as none."""
    if not creds:
        return None
    try:
        data = decode_token(creds.credentials)
    except jwt.PyJWTError:
        return None
    if data.get("typ") != "customer":
        return None
    c = db.get(Customer, int(data["sub"]))
    cafe = db.scalar(select(Cafe.id).where(Cafe.slug == slug))
    return c if c and c.cafe_id == cafe else None


def current_customer(c: Customer | None = Depends(optional_customer)) -> Customer:
    if not c:
        raise HTTPException(401, "Log in to see your account.")
    return c


def customer_out(c: Customer) -> dict:
    return {"id": c.id, "name": c.name, "email": c.email, "phone": c.phone}


def session(c: Customer) -> dict:
    return {"token": make_customer_token(c), "customer": customer_out(c)}


class SignupIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    phone: str = Field(min_length=8, max_length=40)
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


@router.post("/signup")
def signup(slug: str, data: SignupIn, db: Session = Depends(get_db)) -> dict:
    cafe = _cafe(db, slug)
    email = data.email.lower()
    if db.scalar(select(Customer.id).where(Customer.cafe_id == cafe.id, Customer.email == email)):
        raise HTTPException(409, "There's already an account with this email. Log in instead.")
    c = Customer(cafe_id=cafe.id, name=data.name.strip(), email=email, phone=data.phone.strip(),
                 password_hash=hash_password(data.password))
    db.add(c)
    db.commit()
    return session(c)


@router.post("/login")
def login(slug: str, data: LoginIn, db: Session = Depends(get_db)) -> dict:
    cafe = _cafe(db, slug)
    c = db.scalar(select(Customer).where(Customer.cafe_id == cafe.id, Customer.email == data.email.lower()))
    if not c or not verify_password(data.password, c.password_hash):
        raise HTTPException(401, "That email and password don't match.")
    return session(c)


@router.get("")
def account(c: Customer = Depends(current_customer), db: Session = Depends(get_db)) -> dict:
    """The guest's details, their bookings and their pickup orders, newest first."""
    bookings = db.scalars(select(Reservation).where(Reservation.customer_id == c.id).options(selectinload(Reservation.table))
                          .order_by(Reservation.starts_at.desc()).limit(20)).all()
    orders = db.scalars(select(Order).where(Order.customer_id == c.id).options(selectinload(Order.lines), selectinload(Order.table))
                        .order_by(Order.created_at.desc()).limit(20)).all()
    return {"customer": customer_out(c),
            "bookings": [{**reservation_out(r), "token": r.token} for r in bookings],
            "orders": [{**order_out(o), "token": o.token} for o in orders]}
