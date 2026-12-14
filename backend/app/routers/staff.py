"""The staff portal: kitchen queue, tables and bills, bookings and shifts."""
from datetime import date, datetime, timedelta

import jwt
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..billing import apply_discount, bill, move_bill, open_orders, take_payment, use_deposit, void_line
from ..models import Cafe, CafeTable, Order, OrderLine, Reservation, Shift, User
from ..realtime import hub
from ..security import any_staff, decode_token
from ..serialize import order_out, reservation_out, shift_out
from ..services import pay_table
from .guests import cancel

router = APIRouter(prefix="/api/staff", tags=["staff"])
NEXT = {"new": "preparing", "preparing": "ready", "ready": "served"}


def today_start() -> datetime:
    return datetime.combine(date.today(), datetime.min.time())


@router.get("/orders")
def kitchen_orders(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Order).where(Order.cafe_id == user.cafe_id, Order.created_at >= today_start(),
                                          Order.status != "served")
                      .options(selectinload(Order.lines), selectinload(Order.table)).order_by(Order.created_at))
    return [order_out(o) for o in rows]


class StatusIn(BaseModel):
    status: str = Field(pattern="^(new|preparing|ready|served)$")


@router.post("/orders/{order_id}/status")
def set_status(order_id: int, data: StatusIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    o = db.get(Order, order_id)
    if not o or o.cafe_id != user.cafe_id:
        raise HTTPException(404, "That order isn't in your cafe.")
    o.status, o.updated_at = data.status, datetime.now()
    if data.status == "ready" and not o.ready_at:
        o.ready_at = o.updated_at
    db.commit()
    out = order_out(o)
    hub.publish(user.cafe_id, "order", out)
    return out


@router.get("/floor")
def floor(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    """Every table with its open bill and the next booking in the coming three hours."""
    now = datetime.now()
    tables = db.scalars(select(CafeTable).where(CafeTable.cafe_id == user.cafe_id).order_by(CafeTable.number)).all()
    open_orders = db.scalars(select(Order).where(Order.cafe_id == user.cafe_id, Order.paid.is_(False))
                             .options(selectinload(Order.lines))).all()
    soon = db.scalars(select(Reservation).where(Reservation.cafe_id == user.cafe_id, Reservation.status == "booked",
                                                Reservation.starts_at >= now - timedelta(minutes=30),
                                                Reservation.starts_at <= now + timedelta(hours=3))
                      .order_by(Reservation.starts_at)).all()
    out = []
    for t in tables:
        orders = [o for o in open_orders if o.table_id == t.id]
        booking = next((r for r in soon if r.table_id == t.id), None)
        summary = bill(orders)
        out.append({
            "id": t.id, "number": t.number, "seats": t.seats, "token": t.token,
            "state": "eating" if orders else ("booked" if booking else "free"),
            "bill": summary["due"], **{f"bill_{k}": v for k, v in summary.items()},
            "orders": [{"id": o.id, "status": o.status, "total": o.total,
                        "items": [f"{l.quantity} × {l.name}" for l in o.lines if not l.voided],
                        "lines": [{"id": l.id, "name": l.name, "quantity": l.quantity, "options": l.options or [],
                                   "amount": round(l.unit_price * l.quantity, 2), "voided": bool(l.voided)} for l in o.lines]}
                       for o in orders],
            "booking": {"name": booking.name, "guests": booking.guests, "at": booking.starts_at.isoformat()} if booking else None,
        })
    return out


class PayIn(BaseModel):
    method: str = Field(pattern="^(upi|card|cash)$")
    amount: float | None = Field(default=None, gt=0)  # one share of a split bill


def own_table(db: Session, user: User, table_id: int) -> CafeTable:
    t = db.get(CafeTable, table_id)
    if not t or t.cafe_id != user.cafe_id:
        raise HTTPException(404, "That table isn't in your cafe.")
    return t


@router.post("/tables/{table_id}/pay")
def close_bill(table_id: int, data: PayIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    t = own_table(db, user, table_id)
    orders, p = pay_table(db, user.cafe_id, t.id, data.method, data.amount)
    hub.publish(user.cafe_id, "paid", {"table": t.number, "total": p.amount})
    return {"paid": p.amount, "left": bill(orders)["due"], "receipt": p.receipt_token}


class DiscountIn(BaseModel):
    percent: float = Field(default=0, ge=0, le=100)
    amount: float = Field(default=0, ge=0)
    note: str = Field(min_length=1, max_length=120)


@router.post("/tables/{table_id}/discount")
def discount(table_id: int, data: DiscountIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    t = own_table(db, user, table_id)
    orders = open_orders(db, user.cafe_id, t.id)
    apply_discount(db, db.get(Cafe, user.cafe_id), orders, data.percent, data.amount, f"{data.note} ({user.name})")
    hub.publish(user.cafe_id, "bill", {"table": t.number})
    return bill(orders)


class MoveIn(BaseModel):
    to_table_id: int


@router.post("/tables/{table_id}/move")
def move(table_id: int, data: MoveIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    a, b = own_table(db, user, table_id), own_table(db, user, data.to_table_id)
    if a.id == b.id:
        raise HTTPException(422, "Pick a different table.")
    n = move_bill(db, user.cafe_id, a.id, b.id)
    hub.publish(user.cafe_id, "bill", {"table": b.number})
    return {"moved": n, "to": b.number}


class VoidIn(BaseModel):
    reason: str = Field(min_length=1, max_length=120)
    method: str = Field(default="cash", pattern="^(upi|card|cash)$")  # how a refund goes back, if it was paid


@router.post("/lines/{line_id}/void")
def void(line_id: int, data: VoidIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    line = db.get(OrderLine, line_id)
    if not line or line.order.cafe_id != user.cafe_id:
        raise HTTPException(404, "That item isn't in your cafe.")
    if line.order.paid and user.role != "admin":
        raise HTTPException(403, "Only an admin can refund a paid item.")
    p = void_line(db, db.get(Cafe, user.cafe_id), line, f"{data.reason} ({user.name})", data.method)
    hub.publish(user.cafe_id, "bill", {})
    return {"refunded": -p.amount if p else 0, "receipt": p.receipt_token if p else None}


@router.get("/takeaway")
def takeaway_orders(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    """Today's pickup orders that haven't been collected and paid for."""
    rows = db.scalars(select(Order).where(Order.cafe_id == user.cafe_id, Order.kind == "takeaway",
                                          Order.created_at >= today_start() - timedelta(hours=12))
                      .options(selectinload(Order.lines), selectinload(Order.table)).order_by(Order.pickup_at)).all()
    return [order_out(o) for o in rows if not (o.paid and o.status == "served")]


class TakeawayPayIn(BaseModel):
    method: str = Field(pattern="^(upi|card|cash)$")


@router.post("/takeaway/{order_id}/pay")
def pay_pickup(order_id: int, data: TakeawayPayIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    o = db.get(Order, order_id)
    if not o or o.cafe_id != user.cafe_id:
        raise HTTPException(404, "That order isn't in your cafe.")
    p = take_payment(db, db.get(Cafe, user.cafe_id), [o], data.method)
    return {"paid": p.amount, "receipt": p.receipt_token}


@router.get("/reservations")
def bookings(day: date | None = None, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    begin = datetime.combine(day or date.today(), datetime.min.time())
    rows = db.scalars(select(Reservation).where(Reservation.cafe_id == user.cafe_id, Reservation.starts_at >= begin,
                                                Reservation.starts_at < begin + timedelta(days=1))
                      .options(selectinload(Reservation.table)).order_by(Reservation.starts_at))
    return [reservation_out(r) for r in rows]


class BookingStatusIn(BaseModel):
    status: str = Field(pattern="^(booked|seated|cancelled)$")


@router.post("/reservations/{res_id}/status")
def booking_status(res_id: int, data: BookingStatusIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    r = db.get(Reservation, res_id)
    if not r or r.cafe_id != user.cafe_id:
        raise HTTPException(404, "That booking isn't in your cafe.")
    if data.status == "cancelled":
        cancel(db, r)  # a cancellation frees the table for the waitlist; the cafe cancelling refunds any deposit
    else:
        r.status = data.status
        db.commit()
        if r.status == "seated":
            use_deposit(db, db.get(Cafe, user.cafe_id), r.table_id)  # anything already ordered at the table
    return reservation_out(r)


@router.get("/shifts")
def my_shifts(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    begin = today_start()
    mine = db.scalars(select(Shift).where(Shift.user_id == user.id, Shift.ends_at >= datetime.now(),
                                          Shift.starts_at < begin + timedelta(days=14))
                      .options(selectinload(Shift.user)).order_by(Shift.starts_at))
    team = db.scalars(select(Shift).where(Shift.cafe_id == user.cafe_id, Shift.starts_at >= begin,
                                          Shift.starts_at < begin + timedelta(days=1))
                      .options(selectinload(Shift.user)).order_by(Shift.starts_at))
    return {"mine": [shift_out(s) for s in mine], "today": [shift_out(s) for s in team]}


@router.websocket("/live")
async def live(ws: WebSocket, token: str) -> None:
    try:
        data = decode_token(token)
    except jwt.PyJWTError:
        await ws.close(code=4401)
        return
    if data.get("typ") == "customer":  # the live feed is for staff only
        await ws.close(code=4401)
        return
    cafe_id = int(data["cafe"])
    await hub.join(cafe_id, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        hub.leave(cafe_id, ws)
