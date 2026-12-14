"""Guests: their own booking link, the waitlist, the loyalty card, and feedback after paying."""
import re
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Cafe, CafeTable, Feedback, LoyaltyCard, Payment, Reservation, User, WaitlistEntry
from ..realtime import hub
from ..security import admin_only, any_staff
from ..billing import refund_deposit
from ..serialize import reservation_out
from ..services import find_table, is_open_at

router = APIRouter(tags=["guests"])


def _phone(text: str) -> str:
    digits = re.sub(r"\D", "", text)
    if len(digits) < 8:
        raise HTTPException(422, "Give a phone number with at least 8 digits.")
    return digits[-10:]


# ---------- A guest's own booking link ----------

def booking_by_token(db: Session, token: str) -> Reservation:
    r = db.scalar(select(Reservation).where(Reservation.token == token).options(selectinload(Reservation.table)))
    if not r:
        raise HTTPException(404, "There's no booking at this address.")
    return r


REFUND_HOURS = 2  # a guest who cancels at least this long before gets their deposit back


def booking_page(db: Session, r: Reservation) -> dict:
    cafe = db.get(Cafe, r.cafe_id)
    return {**reservation_out(r), "confirmed": r.confirmed, "refund_hours": REFUND_HOURS,
            "refundable": r.deposit_left > 0 and r.starts_at - datetime.now() >= timedelta(hours=REFUND_HOURS),
            "cafe": {"currency": cafe.currency, "name": cafe.name, "slug": cafe.slug, "theme": cafe.theme,
                                                                    "address": cafe.address, "phone": cafe.phone}}


@router.get("/api/public/bookings/{token}")
def my_booking(token: str, db: Session = Depends(get_db)) -> dict:
    return booking_page(db, booking_by_token(db, token))


@router.post("/api/public/bookings/{token}/confirm")
def confirm_booking(token: str, db: Session = Depends(get_db)) -> dict:
    r = booking_by_token(db, token)
    if r.status != "booked":
        raise HTTPException(409, "This booking can't be confirmed any more.")
    r.confirmed = True
    db.commit()
    hub.publish(r.cafe_id, "reservation", reservation_out(r))
    return booking_page(db, r)


def fill_from_waitlist(db: Session, cafe: Cafe, around: datetime) -> list[WaitlistEntry]:
    """After a cancellation, book waiting guests near that time, first come first served, while tables fit."""
    length = timedelta(minutes=cafe.booking_minutes)
    waiting = db.scalars(select(WaitlistEntry).where(WaitlistEntry.cafe_id == cafe.id, WaitlistEntry.status == "waiting",
                                                     WaitlistEntry.wanted_at > around - length, WaitlistEntry.wanted_at < around + length,
                                                     WaitlistEntry.wanted_at > datetime.now())
                         .order_by(WaitlistEntry.created_at)).all()
    booked = []
    for w in waiting:
        table = find_table(db, cafe, w.wanted_at, w.guests)
        if not table:
            continue
        r = Reservation(cafe_id=cafe.id, table_id=table.id, table=table, name=w.name, phone=w.phone, guests=w.guests,
                        starts_at=w.wanted_at, token=secrets.token_urlsafe(12))
        db.add(r)
        db.flush()
        w.status, w.reservation_id = "booked", r.id
        booked.append(w)
        hub.publish(cafe.id, "reservation", reservation_out(r))
    db.commit()
    return booked


def cancel(db: Session, r: Reservation, refund: bool = True) -> None:
    """Cancel a booking and give its table to the waitlist. A deposit is refunded unless `refund` is False."""
    if r.status == "cancelled":
        raise HTTPException(409, "This booking is already cancelled.")
    r.status = "cancelled"
    if refund:
        refund_deposit(db, r)
    db.commit()
    hub.publish(r.cafe_id, "reservation", reservation_out(r))
    fill_from_waitlist(db, db.get(Cafe, r.cafe_id), r.starts_at)


@router.post("/api/public/bookings/{token}/cancel")
def cancel_booking(token: str, db: Session = Depends(get_db)) -> dict:
    r = booking_by_token(db, token)
    if r.starts_at < datetime.now():
        raise HTTPException(409, "This booking has already started.")
    # Late cancellations keep the deposit: the table was held and food may have been planned for it.
    cancel(db, r, refund=r.starts_at - datetime.now() >= timedelta(hours=REFUND_HOURS))
    return booking_page(db, r)


# ---------- The waitlist ----------

class WaitIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=6, max_length=40)
    guests: int = Field(ge=1, le=40)
    wanted_at: datetime


def wait_out(w: WaitlistEntry, db: Session) -> dict:
    r = db.get(Reservation, w.reservation_id) if w.reservation_id else None
    return {"id": w.id, "name": w.name, "phone": w.phone, "guests": w.guests, "wanted_at": w.wanted_at.isoformat(),
            "status": w.status, "booking_token": r.token if r else None, "table": r.table.number if r and r.table else None}


@router.post("/api/public/cafes/{slug}/waitlist")
def join_waitlist(slug: str, data: WaitIn, db: Session = Depends(get_db)) -> dict:
    cafe = db.scalar(select(Cafe).where(Cafe.slug == slug))
    if not cafe:
        raise HTTPException(404, "There's no cafe at this address.")
    when = data.wanted_at.replace(tzinfo=None)
    if when < datetime.now() or not is_open_at(cafe, when):
        raise HTTPException(422, "Pick a time in the future, within the opening hours.")
    w = WaitlistEntry(cafe_id=cafe.id, name=data.name.strip(), phone=data.phone.strip(), guests=data.guests, wanted_at=when,
                      token=secrets.token_urlsafe(12))
    db.add(w)
    db.commit()
    hub.publish(cafe.id, "waitlist", {})
    return {"token": w.token, **wait_out(w, db)}


@router.get("/api/public/waitlist/{token}")
def waitlist_status(token: str, db: Session = Depends(get_db)) -> dict:
    w = db.scalar(select(WaitlistEntry).where(WaitlistEntry.token == token))
    if not w:
        raise HTTPException(404, "There's no waitlist place at this address.")
    cafe = db.get(Cafe, w.cafe_id)
    ahead = db.scalar(select(func.count(WaitlistEntry.id)).where(
        WaitlistEntry.cafe_id == w.cafe_id, WaitlistEntry.status == "waiting", WaitlistEntry.created_at < w.created_at,
        WaitlistEntry.wanted_at > w.wanted_at - timedelta(hours=2), WaitlistEntry.wanted_at < w.wanted_at + timedelta(hours=2))) or 0
    return {**wait_out(w, db), "ahead": ahead, "cafe": {"name": cafe.name, "slug": cafe.slug, "theme": cafe.theme}}


@router.get("/api/staff/waitlist")
def staff_waitlist(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(WaitlistEntry).where(WaitlistEntry.cafe_id == user.cafe_id, WaitlistEntry.status == "waiting",
                                                  WaitlistEntry.wanted_at > datetime.now() - timedelta(hours=1))
                      .order_by(WaitlistEntry.wanted_at)).all()
    return [wait_out(w, db) for w in rows]


@router.post("/api/staff/waitlist/{entry_id}/book")
def book_from_waitlist(entry_id: int, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    w = db.get(WaitlistEntry, entry_id)
    if not w or w.cafe_id != user.cafe_id or w.status != "waiting":
        raise HTTPException(404, "That guest isn't waiting any more.")
    cafe = db.get(Cafe, user.cafe_id)
    if not find_table(db, cafe, w.wanted_at, w.guests):
        raise HTTPException(409, f"No table for {w.guests} is free at that time yet.")
    fill_from_waitlist(db, cafe, w.wanted_at)
    db.refresh(w)
    return wait_out(w, db)


@router.post("/api/staff/waitlist/{entry_id}/remove")
def remove_from_waitlist(entry_id: int, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    w = db.get(WaitlistEntry, entry_id)
    if not w or w.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    w.status = "removed"
    db.commit()
    return {"ok": True}


# ---------- The loyalty card ----------

def card_out(card: LoyaltyCard | None, cafe: Cafe) -> dict:
    stamps = card.stamps if card else 0
    need = cafe.loyalty_stamps or 0
    earned = stamps // need if need else 0
    used = card.rewards_used if card else 0
    return {"stamps": stamps, "needed": need, "toward_next": stamps % need if need else 0,
            "rewards_ready": max(0, earned - used), "reward": cafe.loyalty_reward}


def payment_by_receipt(db: Session, token: str) -> Payment:
    p = db.scalar(select(Payment).where(Payment.receipt_token == token))
    if not p or p.amount <= 0:
        raise HTTPException(404, "There's no payment at this address.")
    return p


class StampIn(BaseModel):
    phone: str = Field(min_length=6, max_length=40)


@router.post("/api/public/receipts/{token}/stamp")
def collect_stamp(token: str, data: StampIn, db: Session = Depends(get_db)) -> dict:
    """One stamp per payment, on the card for this phone number."""
    p = payment_by_receipt(db, token)
    cafe = db.get(Cafe, p.cafe_id)
    if not cafe.loyalty_stamps:
        raise HTTPException(409, "This cafe doesn't have a loyalty card.")
    if p.stamped:
        raise HTTPException(409, "This payment already has its stamp.")
    if p.created_at < datetime.now() - timedelta(days=1):
        raise HTTPException(409, "Stamps are collected on the day you pay.")
    phone = _phone(data.phone)
    card = db.scalar(select(LoyaltyCard).where(LoyaltyCard.cafe_id == cafe.id, LoyaltyCard.phone == phone))
    if not card:
        card = LoyaltyCard(cafe_id=cafe.id, phone=phone, stamps=0, rewards_used=0)
        db.add(card)
    card.stamps += 1
    card.updated_at = datetime.now()
    p.stamped = True
    db.commit()
    return card_out(card, cafe)


@router.get("/api/staff/loyalty/{phone}")
def look_up_card(phone: str, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    card = db.scalar(select(LoyaltyCard).where(LoyaltyCard.cafe_id == cafe.id, LoyaltyCard.phone == _phone(phone)))
    return card_out(card, cafe)


@router.post("/api/staff/loyalty/{phone}/redeem")
def redeem(phone: str, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    card = db.scalar(select(LoyaltyCard).where(LoyaltyCard.cafe_id == cafe.id, LoyaltyCard.phone == _phone(phone)))
    if not card or card_out(card, cafe)["rewards_ready"] < 1:
        raise HTTPException(409, "This card has no reward ready yet.")
    card.rewards_used += 1
    db.commit()
    return card_out(card, cafe)


@router.get("/api/admin/loyalty")
def loyalty_cards(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    rows = db.scalars(select(LoyaltyCard).where(LoyaltyCard.cafe_id == cafe.id).order_by(LoyaltyCard.stamps.desc()).limit(50)).all()
    return {"cards": len(rows), "rewards_used": sum(c.rewards_used for c in rows),
            "top": [{"phone": "•••• " + c.phone[-4:], **card_out(c, cafe)} for c in rows[:10]]}


# ---------- Feedback after paying, seen only by the admin ----------

class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=1000)


@router.post("/api/public/receipts/{token}/feedback")
def leave_feedback(token: str, data: FeedbackIn, db: Session = Depends(get_db)) -> dict:
    p = payment_by_receipt(db, token)
    if db.scalar(select(Feedback.id).where(Feedback.payment_id == p.id)):
        raise HTTPException(409, "Thanks, we already have your feedback for this bill.")
    table = None
    if p.table_id:
        t = db.get(CafeTable, p.table_id)
        table = t.number if t else None
    db.add(Feedback(cafe_id=p.cafe_id, payment_id=p.id, table=table, rating=data.rating, comment=data.comment.strip()))
    db.commit()
    return {"ok": True}


@router.get("/api/admin/feedback")
def feedback(days: int = 30, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    since = datetime.now() - timedelta(days=days)
    rows = db.scalars(select(Feedback).where(Feedback.cafe_id == user.cafe_id, Feedback.created_at >= since)
                      .order_by(Feedback.created_at.desc())).all()
    counts = {n: sum(1 for f in rows if f.rating == n) for n in range(1, 6)}
    return {"days": days, "count": len(rows), "average": round(sum(f.rating for f in rows) / len(rows), 2) if rows else None,
            "counts": counts, "items": [{"id": f.id, "at": f.created_at.isoformat(), "rating": f.rating, "comment": f.comment,
                                         "table": f.table} for f in rows[:60]]}
