"""Shared business rules: bookings, orders and stock."""
from datetime import datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .models import Cafe, CafeTable, Ingredient, MenuItem, Order, OrderLine, RecipeLine, Reservation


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
                    starts_at=starts)
    db.add(r)
    db.commit()
    return r


def place_order(db: Session, cafe_id: int, table: CafeTable | None, lines: list[tuple[int, int]], note: str = "") -> Order:
    if not lines:
        raise HTTPException(422, "Add at least one item before sending the order.")
    ids = [i for i, _ in lines]
    items = {i.id: i for i in db.scalars(select(MenuItem).where(MenuItem.id.in_(ids), MenuItem.cafe_id == cafe_id)
                                         .options(selectinload(MenuItem.recipe).selectinload(RecipeLine.ingredient)))}
    order = Order(cafe_id=cafe_id, table_id=table.id if table else None, table=table, note=note[:240])
    for item_id, qty in lines:
        item = items.get(item_id)
        if not item or not item.available:
            raise HTTPException(422, "Something in your order is no longer on the menu. Remove it and try again.")
        cost = sum(r.quantity * r.ingredient.cost_per_unit for r in item.recipe)
        order.lines.append(OrderLine(item_id=item.id, name=item.name, quantity=qty, unit_price=item.price,
                                     unit_cost=round(cost, 2)))
    order.total = round(sum(l.unit_price * l.quantity for l in order.lines), 2)
    order.cost = round(sum(l.unit_cost * l.quantity for l in order.lines), 2)
    db.add(order)
    db.commit()
    return order


def deduct_stock(db: Session, orders: list[Order]) -> None:
    """When a bill is paid, take the ingredients its dishes used out of stock."""
    item_ids = {l.item_id for o in orders for l in o.lines if l.item_id}
    recipes = db.scalars(select(RecipeLine).where(RecipeLine.item_id.in_(item_ids))).all()
    use: dict[int, float] = {}
    for o in orders:
        for l in o.lines:
            for r in recipes:
                if r.item_id == l.item_id:
                    use[r.ingredient_id] = use.get(r.ingredient_id, 0) + r.quantity * l.quantity
    for ing in db.scalars(select(Ingredient).where(Ingredient.id.in_(use))):
        ing.stock = max(0.0, ing.stock - use[ing.id])


def pay_table(db: Session, cafe_id: int, table_id: int, method: str) -> list[Order]:
    orders = db.scalars(select(Order).where(Order.cafe_id == cafe_id, Order.table_id == table_id, Order.paid.is_(False))
                        .options(selectinload(Order.lines))).all()
    if not orders:
        raise HTTPException(409, "There's nothing left to pay on this table.")
    now = datetime.now()
    for o in orders:
        o.paid, o.payment_method, o.paid_at = True, method, now
    deduct_stock(db, orders)
    db.commit()
    return orders
