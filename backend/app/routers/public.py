"""What customers use: a cafe's page, table bookings, ordering from the table and ordering for pickup.

A guest with an account (routers/customers.py) books and orders without paying ahead. A guest without one
pays when they book: a deposit a head for a table, or the whole order for pickup. That keeps out fake
bookings and food made for people who never come."""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..billing import bill, open_orders, receipt, take_deposit, take_payment, use_deposit
from ..models import Cafe, CafeTable, Customer, MenuItem, Order, Payment
from ..realtime import hub
from ..serialize import cafe_public, item_public, order_out, reservation_out
from ..services import book, is_open_at, pay_table, place_order, sold_out_ids
from .customers import optional_customer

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
    gone = sold_out_ids(db, cafe_id)
    return [{**item_public(i), "sold_out": i.id in gone} for i in rows]


def page_payload(db: Session, cafe: Cafe, draft: bool = False) -> dict:
    menu = menu_for(db, cafe.id)
    return {"cafe": cafe_public(cafe, draft, [m["photo"] for m in menu if m["photo"]]), "menu": menu}


@router.get("/cafes/{slug}")
def cafe_page(slug: str, db: Session = Depends(get_db)) -> dict:
    return page_payload(db, cafe_by_slug(db, slug))


class BookingIn(BaseModel):
    name: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=40)
    guests: int = Field(ge=1, le=40)
    starts_at: datetime
    method: str | None = Field(default=None, pattern="^(upi|card)$")  # how a guest without an account pays the deposit


def _guest_details(data, customer: Customer | None) -> tuple[str, str]:
    """The name and phone for a booking or order: from the account, or as typed by a guest without one."""
    name = (data.name or "").strip() or (customer.name if customer else "")
    phone = (data.phone or "").strip() or (customer.phone if customer else "")
    if not name:
        raise HTTPException(422, "Add the name for the booking.")
    if not customer and len("".join(ch for ch in phone if ch.isdigit())) < 8:
        raise HTTPException(422, "Add a phone number with at least 8 digits, so the cafe can reach you.")
    return name, phone


@router.post("/cafes/{slug}/reservations")
def make_booking(slug: str, data: BookingIn, db: Session = Depends(get_db),
                 customer: Customer | None = Depends(optional_customer)) -> dict:
    cafe = cafe_by_slug(db, slug)
    name, phone = _guest_details(data, customer)
    needs_deposit = not customer and (cafe.booking_deposit or 0) > 0
    if needs_deposit and not data.method:
        raise HTTPException(422, "Choose how to pay the deposit, or log in to book without one.")
    r = book(db, cafe, name, phone, data.guests, data.starts_at.replace(tzinfo=None))
    p = None
    if customer:
        r.customer_id = customer.id
    elif needs_deposit:
        p = take_deposit(db, cafe, r, data.method)
    db.commit()
    hub.publish(cafe.id, "reservation", reservation_out(r))
    return {**reservation_out(r), "token": r.token, "receipt": p.receipt_token if p else None}


@router.get("/tables/{token}")
def table_page(token: str, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    cafe = db.get(Cafe, table.cafe_id)
    return {"cafe": cafe_public(cafe), "table": {"number": table.number}, "menu": menu_for(db, cafe.id)}


class LineIn(BaseModel):
    item_id: int
    quantity: int = Field(ge=1, le=50)
    options: list[str] = Field(default_factory=list, max_length=12)


class OrderIn(BaseModel):
    lines: list[LineIn] = Field(max_length=60)
    note: str = Field(default="", max_length=240)


@router.post("/tables/{token}/orders")
def order_from_table(token: str, data: OrderIn, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    order = place_order(db, table.cafe_id, table, [l.model_dump() for l in data.lines], data.note)
    use_deposit(db, db.get(Cafe, table.cafe_id), table.id)  # a seated guest's booking deposit comes off the bill
    db.refresh(order)
    out = order_out(order)
    hub.publish(table.cafe_id, "order", out)
    return out


@router.get("/tables/{token}/bill")
def table_bill(token: str, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    orders = open_orders(db, table.cafe_id, table.id)
    return {"orders": [order_out(o) for o in orders], **bill(orders)}


class PayIn(BaseModel):
    method: str = Field(pattern="^(upi|card|cash)$")
    amount: float | None = Field(default=None, gt=0)  # one share of a split bill; leave out to pay it all


@router.post("/tables/{token}/pay")
def pay(token: str, data: PayIn, db: Session = Depends(get_db)) -> dict:
    """A stand-in for a real payment provider: it records the payment and, once the bill is paid, the stock use."""
    table = table_by_token(db, token)
    orders, p = pay_table(db, table.cafe_id, table.id, data.method, data.amount)
    left = bill(orders)["due"]
    hub.publish(table.cafe_id, "paid", {"table": table.number, "total": p.amount})
    return {"paid": p.amount, "method": data.method, "left": left, "receipt": p.receipt_token}


@router.get("/receipts/{token}")
def get_receipt(token: str, db: Session = Depends(get_db)) -> dict:
    p = db.scalar(select(Payment).where(Payment.receipt_token == token))
    if not p:
        raise HTTPException(404, "There's no receipt at this address.")
    return receipt(db, p)


# ---------- Takeaway: order on the cafe's page, pick up at the counter ----------

class TakeawayIn(BaseModel):
    name: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=40)
    pickup_at: datetime
    lines: list[LineIn] = Field(max_length=60)
    note: str = Field(default="", max_length=240)
    method: str | None = Field(default=None, pattern="^(upi|card)$")  # a guest without an account pays as they order


@router.post("/cafes/{slug}/takeaway")
def order_takeaway(slug: str, data: TakeawayIn, db: Session = Depends(get_db),
                   customer: Customer | None = Depends(optional_customer)) -> dict:
    cafe = cafe_by_slug(db, slug)
    name, phone = _guest_details(data, customer)
    if not customer and not data.method:
        raise HTTPException(422, "Choose how to pay, or log in to pay when you collect.")
    if cafe.takeaway is False:
        raise HTTPException(409, "This cafe isn't taking pickup orders online.")
    when = data.pickup_at.replace(tzinfo=None)
    if when < datetime.now() + timedelta(minutes=10):
        raise HTTPException(422, "Pick a pickup time at least 10 minutes from now.")
    if not is_open_at(cafe, when):
        raise HTTPException(422, "The cafe is closed at that time. Pick a time within the opening hours.")
    order = place_order(db, cafe.id, None, [l.model_dump() for l in data.lines], data.note, kind="takeaway",
                        customer=(name, phone), pickup_at=when)
    if customer:
        order.customer_id = customer.id
        db.commit()
    else:
        take_payment(db, cafe, [order], data.method)  # paid before the kitchen starts on it
    hub.publish(cafe.id, "order", order_out(order))
    return {"token": order.token, **order_out(order)}


def takeaway_by_token(db: Session, token: str) -> Order:
    o = db.scalar(select(Order).where(Order.token == token).options(selectinload(Order.lines), selectinload(Order.table)))
    if not o:
        raise HTTPException(404, "There's no order at this address.")
    return o


@router.get("/takeaway/{token}")
def takeaway_status(token: str, db: Session = Depends(get_db)) -> dict:
    o = takeaway_by_token(db, token)
    cafe = db.get(Cafe, o.cafe_id)
    pays = db.scalars(select(Payment).where(Payment.cafe_id == o.cafe_id, Payment.created_at >= o.created_at)).all()
    receipt_token = next((p.receipt_token for p in pays if o.id in (p.order_ids or []) and p.amount > 0), None)
    return {"order": order_out(o), "cafe": cafe_public(cafe), **bill([o]), "receipt": receipt_token}


class TakeawayPayIn(BaseModel):
    method: str = Field(pattern="^(upi|card)$")


@router.post("/takeaway/{token}/pay")
def pay_takeaway(token: str, data: TakeawayPayIn, db: Session = Depends(get_db)) -> dict:
    o = takeaway_by_token(db, token)
    p = take_payment(db, db.get(Cafe, o.cafe_id), [o], data.method)
    hub.publish(o.cafe_id, "paid", {"table": None, "total": p.amount})
    return {"paid": p.amount, "receipt": p.receipt_token}
