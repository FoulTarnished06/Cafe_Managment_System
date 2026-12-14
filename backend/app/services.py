"""Shared business rules: bookings and orders. Bills and payments are in billing.py."""
import secrets
from datetime import datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .billing import choose, open_orders, recompute, take_payment
from .models import Cafe, CafeTable, Ingredient, MenuItem, Order, OrderLine, Payment, RecipeLine, Reservation


def _hm(text: str) -> time:
    h, m = text.split(":")
    return time(int(h), int(m))


def is_open_at(cafe: Cafe, when: datetime) -> bool:
    day = cafe.hours[when.weekday()] if cafe.hours and len(cafe.hours) == 7 else None
    if not day or day.get("closed") or not day.get("open") or not day.get("close"):
        return False
    opens, closes = _hm(day["open"]), _hm(day["close"])
    t = when.time()
    if closes <= opens:  # closes after midnight
        return t >= opens or t < closes
    return opens <= t < closes


def find_table(db: Session, cafe: Cafe, starts: datetime, guests: int) -> CafeTable | None:
    """The smallest free table that seats everyone for the booking length."""
    length = timedelta(minutes=cafe.booking_minutes)
    tables = db.scalars(select(CafeTable).where(CafeTable.cafe_id == cafe.id, CafeTable.seats >= guests)
                        .order_by(CafeTable.seats, CafeTable.number)).all()
    clashes = db.scalars(select(Reservation).where(
        Reservation.cafe_id == cafe.id, Reservation.status != "cancelled",
        Reservation.starts_at > starts - length, Reservation.starts_at < starts + length)).all()
    taken = {r.table_id for r in clashes}
    return next((t for t in tables if t.id not in taken), None)


def book(db: Session, cafe: Cafe, name: str, phone: str, guests: int, starts: datetime) -> Reservation:
    if starts < datetime.now() - timedelta(minutes=5):
        raise HTTPException(422, "Pick a time that hasn't passed yet.")
    if not is_open_at(cafe, starts):
        raise HTTPException(422, "The cafe is closed at that time. Pick a time within the opening hours.")
    table = find_table(db, cafe, starts, guests)
    if not table:
        raise HTTPException(409, f"No table for {guests} is free at that time. Try another time.")
    r = Reservation(cafe_id=cafe.id, table_id=table.id, table=table, name=name, phone=phone, guests=guests,
                    starts_at=starts, token=secrets.token_urlsafe(12))
    db.add(r)
    db.commit()
    return r


def sold_out_ids(db: Session, cafe_id: int) -> set[int]:
    """Dishes that can't be made: one of their ingredients has less in stock than one serving needs."""
    rows = db.execute(select(RecipeLine.item_id, RecipeLine.quantity, Ingredient.stock)
                      .join(Ingredient, Ingredient.id == RecipeLine.ingredient_id)
                      .where(Ingredient.cafe_id == cafe_id)).all()
    return {item_id for item_id, qty, stock in rows if stock < qty}


def place_order(db: Session, cafe_id: int, table: CafeTable | None, lines: list[dict], note: str = "",
                kind: str = "table", customer: tuple[str, str] = ("", ""), pickup_at: datetime | None = None) -> Order:
    """An order from a table or for pickup. Each line is {item_id, quantity, options}; options are choice names."""
    if not lines:
        raise HTTPException(422, "Add at least one item before sending the order.")
    ids = [l["item_id"] for l in lines]
    items = {i.id: i for i in db.scalars(select(MenuItem).where(MenuItem.id.in_(ids), MenuItem.cafe_id == cafe_id)
                                         .options(selectinload(MenuItem.recipe).selectinload(RecipeLine.ingredient)))}
    order = Order(cafe_id=cafe_id, table_id=table.id if table else None, table=table, note=note[:240], kind=kind,
                  customer_name=customer[0][:120], customer_phone=customer[1][:40], pickup_at=pickup_at)
    if kind == "takeaway":
        order.token = secrets.token_urlsafe(12)
    for line in lines:
        item = items.get(line["item_id"])
        if not item or not item.available:
            raise HTTPException(422, "Something in your order is no longer on the menu. Remove it and try again.")
        if item.id in sold_out_ids(db, cafe_id):
            raise HTTPException(422, f"{item.name} has just sold out. Remove it and try again.")
        price, chosen = choose(item, line.get("options") or [])
        cost = sum(r.quantity * r.ingredient.cost_per_unit for r in item.recipe)
        order.lines.append(OrderLine(item_id=item.id, name=item.name, quantity=line["quantity"], unit_price=price,
                                     unit_cost=round(cost, 2), options=chosen))
    recompute(order, db.get(Cafe, cafe_id))
    db.add(order)
    db.commit()
    return order


def pay_table(db: Session, cafe_id: int, table_id: int, method: str, amount: float | None = None) -> tuple[list[Order], Payment]:
    """Pay what's due on a table, or one share of it when the bill is split."""
    orders = open_orders(db, cafe_id, table_id)
    payment = take_payment(db, db.get(Cafe, cafe_id), orders, method, amount, table_id)
    return orders, payment
