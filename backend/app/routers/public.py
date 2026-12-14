"""What customers use, without an account: a cafe's page, table bookings, and ordering from the table."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Cafe, CafeTable, MenuItem, Order
from ..realtime import hub
from ..serialize import cafe_public, item_public, order_out, reservation_out
from ..services import book, pay_table, place_order

router = APIRouter(prefix="/api/public", tags=["public"])


def cafe_by_slug(db: Session, slug: str) -> Cafe:
    cafe = db.scalar(select(Cafe).where(Cafe.slug == slug))
    if not cafe:
        raise HTTPException(404, "There's no cafe at this address.")
    return cafe


def table_by_token(db: Session, token: str) -> CafeTable:
    table = db.scalar(select(CafeTable).where(CafeTable.token == token))
    if not table:
        raise HTTPException(404, "This table code isn't valid any more. Ask a member of staff for help.")
    return table


def menu_for(db: Session, cafe_id: int) -> list[dict]:
    rows = db.scalars(select(MenuItem).where(MenuItem.cafe_id == cafe_id, MenuItem.available.is_(True))
                      .order_by(MenuItem.sort, MenuItem.id))
    return [item_public(i) for i in rows]


def page_payload(db: Session, cafe: Cafe, draft: bool = False) -> dict:
    menu = menu_for(db, cafe.id)
    return {"cafe": cafe_public(cafe, draft, [m["photo"] for m in menu if m["photo"]]), "menu": menu}


@router.get("/cafes/{slug}")
def cafe_page(slug: str, db: Session = Depends(get_db)) -> dict:
    return page_payload(db, cafe_by_slug(db, slug))


class BookingIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(default="", max_length=40)
    guests: int = Field(ge=1, le=40)
    starts_at: datetime


@router.post("/cafes/{slug}/reservations")
def make_booking(slug: str, data: BookingIn, db: Session = Depends(get_db)) -> dict:
    cafe = cafe_by_slug(db, slug)
    r = book(db, cafe, data.name.strip(), data.phone.strip(), data.guests, data.starts_at.replace(tzinfo=None))
    hub.publish(cafe.id, "reservation", reservation_out(r))
    return reservation_out(r)


@router.get("/tables/{token}")
def table_page(token: str, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    cafe = db.get(Cafe, table.cafe_id)
    return {"cafe": cafe_public(cafe), "table": {"number": table.number}, "menu": menu_for(db, cafe.id)}


class LineIn(BaseModel):
    item_id: int
    quantity: int = Field(ge=1, le=50)


class OrderIn(BaseModel):
    lines: list[LineIn] = Field(max_length=60)
    note: str = Field(default="", max_length=240)


@router.post("/tables/{token}/orders")
def order_from_table(token: str, data: OrderIn, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    order = place_order(db, table.cafe_id, table, [(l.item_id, l.quantity) for l in data.lines], data.note)
    out = order_out(order)
    hub.publish(table.cafe_id, "order", out)
    return out


@router.get("/tables/{token}/bill")
def table_bill(token: str, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    orders = db.scalars(select(Order).where(Order.table_id == table.id, Order.paid.is_(False))
                        .options(selectinload(Order.lines), selectinload(Order.table)).order_by(Order.created_at)).all()
    return {"orders": [order_out(o) for o in orders], "total": round(sum(o.total for o in orders), 2)}


class PayIn(BaseModel):
    method: str = Field(pattern="^(upi|card|cash)$")


@router.post("/tables/{token}/pay")
def pay(token: str, data: PayIn, db: Session = Depends(get_db)) -> dict:
    """A stand-in for a real payment provider: it marks the bill paid and takes the stock out."""
    table = table_by_token(db, token)
    orders = pay_table(db, table.cafe_id, table.id, data.method)
    total = round(sum(o.total for o in orders), 2)
    hub.publish(table.cafe_id, "paid", {"table": table.number, "total": total})
    return {"paid": total, "method": data.method}
