"""The staff portal: kitchen queue, tables and bills, bookings and shifts."""
from datetime import date, datetime, timedelta

import jwt
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import CafeTable, Order, Reservation, Shift, User
from ..realtime import hub
from ..security import any_staff, decode_token
from ..serialize import order_out, reservation_out, shift_out
from ..services import pay_table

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
        out.append({
            "id": t.id, "number": t.number, "seats": t.seats, "token": t.token,
            "state": "eating" if orders else ("booked" if booking else "free"),
            "bill": round(sum(o.total for o in orders), 2),
            "orders": [{"id": o.id, "status": o.status, "total": o.total,
                        "items": [f"{l.quantity} × {l.name}" for l in o.lines]} for o in orders],
            "booking": {"name": booking.name, "guests": booking.guests, "at": booking.starts_at.isoformat()} if booking else None,
        })
    return out


class PayIn(BaseModel):
    method: str = Field(pattern="^(upi|card|cash)$")


@router.post("/tables/{table_id}/pay")
def close_bill(table_id: int, data: PayIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    t = db.get(CafeTable, table_id)
    if not t or t.cafe_id != user.cafe_id:
        raise HTTPException(404, "That table isn't in your cafe.")
    orders = pay_table(db, user.cafe_id, t.id, data.method)
    total = round(sum(o.total for o in orders), 2)
    hub.publish(user.cafe_id, "paid", {"table": t.number, "total": total})
    return {"paid": total}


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
    r.status = data.status
    db.commit()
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
    cafe_id = int(data["cafe"])
    await hub.join(cafe_id, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        hub.leave(cafe_id, ws)
