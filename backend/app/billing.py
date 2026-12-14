"""Bills: option prices, GST, discounts, payments (whole or split), voids, refunds, receipts and moving tables."""
import secrets
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .models import Cafe, Ingredient, MenuItem, Order, OrderLine, Payment, RecipeLine, Reservation


def choose(item: MenuItem, picked: list[str]) -> tuple[float, list[str]]:
    """The unit price with the chosen options, and the choices in menu order. Each group takes at most one choice."""
    price, chosen = item.price, []
    picked_set = set(picked)
    for group in item.options or []:
        names = [c["name"] for c in group.get("choices", [])]
        hits = [c for c in group.get("choices", []) if c["name"] in picked_set]
        if len(hits) > 1:
            raise HTTPException(422, f"Pick one {group['name'].lower()} for {item.name}.")
        if not hits and group.get("required"):
            raise HTTPException(422, f"Pick a {group['name'].lower()} for {item.name}.")
        for c in hits:
            price += float(c.get("price") or 0)
            chosen.append(c["name"])
        picked_set -= set(names)
    if picked_set:
        raise HTTPException(422, f"{item.name} doesn't come with {', '.join(sorted(picked_set))}.")
    return round(price, 2), chosen


def recompute(order: Order, cafe: Cafe) -> None:
    """Totals from the lines still on the bill: discount first, then GST, included in prices or added on top."""
    live = [l for l in order.lines if not l.voided]
    subtotal = sum(l.unit_price * l.quantity for l in live)
    gross = max(0.0, subtotal - (order.discount or 0))
    rate = (cafe.gst_rate or 0) / 100
    if cafe.gst_included:
        order.tax = round(gross * rate / (1 + rate), 2)
        order.total = round(gross, 2)
    else:
        order.tax = round(gross * rate, 2)
        order.total = round(gross + order.tax, 2)
    order.cost = round(sum(l.unit_cost * l.quantity for l in live), 2)


def open_orders(db: Session, cafe_id: int, table_id: int | None = None, order_ids: list[int] | None = None) -> list[Order]:
    q = select(Order).where(Order.cafe_id == cafe_id, Order.paid.is_(False))
    if table_id is not None:
        q = q.where(Order.table_id == table_id)
    if order_ids is not None:
        q = q.where(Order.id.in_(order_ids))
    return db.scalars(q.options(selectinload(Order.lines), selectinload(Order.table)).order_by(Order.created_at)).all()


def due(o: Order) -> float:
    return round(max(0.0, o.total - (o.amount_paid or 0)), 2)


def bill(orders: list[Order]) -> dict:
    lines = [l for o in orders for l in o.lines]
    subtotal = sum(l.unit_price * l.quantity for l in lines if not l.voided)
    return {"subtotal": round(subtotal, 2), "discount": round(sum(o.discount or 0 for o in orders), 2),
            "tax": round(sum(o.tax or 0 for o in orders), 2), "total": round(sum(o.total for o in orders), 2),
            "paid": round(sum(o.amount_paid or 0 for o in orders), 2), "due": round(sum(due(o) for o in orders), 2)}


def deduct_stock(db: Session, orders: list[Order]) -> None:
    """Take the ingredients of what was served out of stock. Voided lines weren't made, so they're skipped."""
    lines = [l for o in orders for l in o.lines if l.item_id and not l.voided]
    recipes = db.scalars(select(RecipeLine).where(RecipeLine.item_id.in_({l.item_id for l in lines}))).all()
    use: dict[int, float] = {}
    for l in lines:
        for r in recipes:
            if r.item_id == l.item_id:
                use[r.ingredient_id] = use.get(r.ingredient_id, 0) + r.quantity * l.quantity
    for ing in db.scalars(select(Ingredient).where(Ingredient.id.in_(use))):
        ing.stock = max(0.0, ing.stock - use[ing.id])


def _receipt_no(db: Session, cafe_id: int) -> str:
    today = date.today()
    n = db.scalar(select(func.count(Payment.id)).where(Payment.cafe_id == cafe_id,
                                                       Payment.created_at >= datetime.combine(today, time.min))) or 0
    return f"{today:%y%m%d}-{n + 1:03d}"


def take_payment(db: Session, cafe: Cafe, orders: list[Order], method: str, amount: float | None = None,
                 table_id: int | None = None, note: str = "") -> Payment:
    """Pay all that's due on these orders, or part of it (one person's share of a split bill).
    Orders that are paid in full are closed and their stock is taken out."""
    owed = round(sum(due(o) for o in orders), 2)
    if owed <= 0:
        raise HTTPException(409, "There's nothing left to pay on this table.")
    pay = owed if amount is None else round(amount, 2)
    if pay <= 0 or pay > owed + 0.01:
        raise HTTPException(422, f"Pay between {0.01} and {owed}.")
    left, tax, closed = pay, 0.0, []
    for o in orders:
        if left <= 0:
            break
        part = min(left, due(o))
        if part <= 0:
            continue
        tax += (o.tax or 0) * part / o.total if o.total else 0
        o.amount_paid = round((o.amount_paid or 0) + part, 2)
        left = round(left - part, 2)
        if due(o) <= 0.009:
            o.paid, o.payment_method, o.paid_at = True, method, datetime.now()
            closed.append(o)
    deduct_stock(db, closed)
    p = Payment(cafe_id=cafe.id, table_id=table_id, order_ids=[o.id for o in orders], amount=pay, tax=round(tax, 2),
                method=method, note=note[:160], receipt_no=_receipt_no(db, cafe.id), receipt_token=secrets.token_urlsafe(16))
    db.add(p)
    db.commit()
    return p


# ---------- Booking deposits: paid ahead by guests who book without an account ----------

def take_deposit(db: Session, cafe: Cafe, r: Reservation, method: str) -> Payment | None:
    """Record the deposit for a booking: the cafe's amount a head. Nothing is taken when the cafe sets it to 0."""
    amount = round((cafe.booking_deposit or 0) * r.guests, 2)
    if amount <= 0:
        return None
    p = Payment(cafe_id=cafe.id, table_id=r.table_id, order_ids=[], amount=amount, tax=0, method=method,
                note=f"Booking deposit: {r.name}, {r.guests} guests, {r.starts_at:%d %b %H:%M}"[:160],
                receipt_no=_receipt_no(db, cafe.id), receipt_token=secrets.token_urlsafe(16))
    db.add(p)
    db.flush()
    r.deposit = r.deposit_left = amount
    r.deposit_payment_id = p.id
    return p


def use_deposit(db: Session, cafe: Cafe, table_id: int | None) -> float:
    """Take a seated guest's deposit off what their table owes. Orders it covers in full are closed.
    Returns how much came off."""
    if not table_id:
        return 0.0
    start = datetime.combine(date.today(), time.min)
    r = db.scalar(select(Reservation).where(Reservation.cafe_id == cafe.id, Reservation.table_id == table_id,
                                            Reservation.status == "seated", Reservation.deposit_left > 0,
                                            Reservation.starts_at >= start, Reservation.starts_at < start + timedelta(days=1)))
    if not r:
        return 0.0
    orders = open_orders(db, cafe.id, table_id)
    left, used, tax, closed = r.deposit_left, 0.0, 0.0, []
    for o in orders:
        part = min(left, due(o))
        if part <= 0:
            continue
        tax += (o.tax or 0) * part / o.total if o.total else 0
        o.amount_paid = round((o.amount_paid or 0) + part, 2)
        left, used = round(left - part, 2), round(used + part, 2)
        if due(o) <= 0.009:
            o.paid, o.payment_method, o.paid_at = True, "deposit", datetime.now()
            closed.append(o)
    if used <= 0:
        return 0.0
    deduct_stock(db, closed)
    r.deposit_left = left
    p = db.get(Payment, r.deposit_payment_id) if r.deposit_payment_id else None
    if p:  # the deposit's receipt now shows what it paid for
        p.order_ids = list(dict.fromkeys([*(p.order_ids or []), *[o.id for o in orders if o.amount_paid]]))
        p.tax = round((p.tax or 0) + tax, 2)
    db.commit()
    return used


def refund_deposit(db: Session, r: Reservation, note: str = "Deposit refund") -> Payment | None:
    """Give back what's left of a booking's deposit."""
    if not r.deposit_left or r.deposit_left <= 0:
        return None
    first = db.get(Payment, r.deposit_payment_id) if r.deposit_payment_id else None
    p = Payment(cafe_id=r.cafe_id, table_id=r.table_id, order_ids=[], amount=-r.deposit_left, tax=0,
                method=first.method if first else "upi", note=f"{note}: {r.name}"[:160],
                receipt_no=_receipt_no(db, r.cafe_id), receipt_token=secrets.token_urlsafe(16))
    db.add(p)
    r.deposit_refunded = round((r.deposit_refunded or 0) + r.deposit_left, 2)
    r.deposit_left = 0
    return p


def apply_discount(db: Session, cafe: Cafe, orders: list[Order], percent: float = 0, amount: float = 0, note: str = "") -> None:
    """A discount on a bill, shared across its orders in proportion to their size."""
    if not orders:
        raise HTTPException(409, "There's no open bill to discount.")
    if any(o.amount_paid for o in orders):
        raise HTTPException(409, "Part of this bill is already paid. Discount it before anyone pays.")
    subtotal = sum(l.unit_price * l.quantity for o in orders for l in o.lines if not l.voided)
    off = subtotal * percent / 100 if percent else amount
    if off < 0 or off > subtotal:
        raise HTTPException(422, "The discount can't be more than the bill.")
    for o in orders:
        share = sum(l.unit_price * l.quantity for l in o.lines if not l.voided)
        o.discount = round(off * share / subtotal, 2) if subtotal else 0
        o.discount_note = note[:120]
        recompute(o, cafe)
    db.commit()


def void_line(db: Session, cafe: Cafe, line: OrderLine, reason: str, method: str = "cash") -> Payment | None:
    """Take a line off. Before paying, it simply leaves the bill; after paying, its price is refunded."""
    order = line.order
    if line.voided:
        raise HTTPException(409, "That item is already off the bill.")
    line.voided, line.void_reason = True, reason[:120]
    if not order.paid:
        recompute(order, cafe)
        db.commit()
        return None
    before = order.total
    recompute(order, cafe)
    back = round(before - order.total, 2)
    order.amount_paid = round((order.amount_paid or 0) - back, 2)
    rate = (cafe.gst_rate or 0) / 100
    p = Payment(cafe_id=cafe.id, table_id=order.table_id, order_ids=[order.id], amount=-back,
                tax=-round(back * rate / (1 + rate), 2), method=method, note=f"Refund: {line.quantity} × {line.name}. {reason}"[:160],
                receipt_no=_receipt_no(db, cafe.id), receipt_token=secrets.token_urlsafe(16))
    db.add(p)
    db.commit()
    return p


def move_bill(db: Session, cafe_id: int, from_table: int, to_table: int) -> int:
    """Move a table's open orders to another table. If that table has a bill too, they merge into one."""
    orders = open_orders(db, cafe_id, from_table)
    if not orders:
        raise HTTPException(409, "That table has no open bill to move.")
    for o in orders:
        o.table_id = to_table
    db.commit()
    return len(orders)


def receipt(db: Session, p: Payment) -> dict:
    cafe = db.get(Cafe, p.cafe_id)
    orders = db.scalars(select(Order).where(Order.id.in_(p.order_ids or [])).options(selectinload(Order.lines),
                                                                                   selectinload(Order.table))).all()
    total = sum(o.total for o in orders)
    share = p.amount / total if total else 1
    lines = [{"name": l.name, "options": l.options or [], "quantity": l.quantity, "amount": round(l.unit_price * l.quantity, 2),
              "voided": l.voided} for o in orders for l in o.lines]
    return {"cafe": {"name": cafe.name, "address": cafe.address, "gstin": cafe.gstin, "currency": cafe.currency,
                     "gst_rate": cafe.gst_rate, "gst_included": cafe.gst_included, "theme": cafe.theme},
            "receipt_no": p.receipt_no, "at": p.created_at.isoformat(), "method": p.method, "note": p.note,
            "table": orders[0].table.number if orders and orders[0].table else None,
            "customer": orders[0].customer_name if orders else "", "lines": lines,
            "discount": round(sum(o.discount or 0 for o in orders), 2), "bill_total": round(total, 2),
            "bill_tax": round(sum(o.tax or 0 for o in orders), 2), "amount": p.amount,
            "tax": p.tax, "split": abs(share - 1) > 0.01 and p.amount > 0}
