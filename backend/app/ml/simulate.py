"""What-if: next week's profit if prices, staffing or stock ordering change.

- Demand comes from the forecast. Its reaction to price is a price elasticity estimated from the cafe's
  own history (log-linear regression of daily item sales on price, with item and weekday effects).
- Each person on shift can serve a set number of orders an hour; demand above that is lost.
- Ordering more stock than needed adds waste; ordering less adds missed sales when items run out.
"""
from datetime import date, timedelta

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Cafe, Order, Shift, User, WasteLog
from .data import load_sales
from .forecast import forecast

ORDERS_PER_STAFF_HOUR = 12
DEFAULT_ELASTICITY = -1.0


def elasticity(db: Session, cafe_id: int) -> dict:
    sales = load_sales(db, cafe_id, days=120)
    if len(sales.when) < 500:
        return {"value": DEFAULT_ELASTICITY, "estimated": False}
    keys: dict[tuple, list] = {}
    for when, iid, q, p in zip(sales.when, sales.item_ids.tolist(), sales.qty.tolist(), sales.price.tolist()):
        k = (when.date(), iid)
        row = keys.setdefault(k, [0.0, p])
        row[0] += q
    items = sorted({k[1] for k in keys})
    varied = [i for i in items if len({round(v[1]) for k, v in keys.items() if k[1] == i}) > 1]
    if not varied:
        return {"value": DEFAULT_ELASTICITY, "estimated": False}
    # Items whose price never changed stay in as a comparison group, so the shared trend and
    # weekday swings aren't mistaken for a reaction to price.
    rows, y = [], []
    first = min(k[0] for k in keys)
    for (d, i), (q, p) in keys.items():
        x = [np.log(p) if i in varied else 0.0, (d - first).days / 100]
        x += [1.0 if i == j else 0.0 for j in items]
        x += [1.0 if d.weekday() == w else 0.0 for w in range(1, 7)]
        rows.append(x)
        y.append(np.log(q + 0.5))
    coef, *_ = np.linalg.lstsq(np.array(rows), np.array(y), rcond=None)
    value = float(np.clip(coef[0], -3.0, -0.1))
    return {"value": round(value, 2), "estimated": True, "items": len(varied)}


def simulate(db: Session, cafe: Cafe, price_change: float, staff_per_shift: int, stock_buffer: float) -> dict:
    fc = forecast(db, cafe)
    if not fc.get("ready"):
        return {"ready": False, "reason": fc.get("reason")}
    today = date.today()
    since = today - timedelta(days=28)
    avg = db.execute(select(func.avg(Order.total), func.avg(Order.cost)).where(
        Order.cafe_id == cafe.id, Order.created_at >= since)).one()
    avg_bill, avg_cost = float(avg[0] or 0), float(avg[1] or 0)
    items_per_order = _items_per_order(db, cafe.id)
    wage = db.scalar(select(func.avg(User.hourly_wage)).where(User.cafe_id == cafe.id, User.role != "admin",
                                                               User.active.is_(True))) or 120.0
    weekly_waste = float(db.scalar(select(func.sum(WasteLog.cost)).where(
        WasteLog.cafe_id == cafe.id, WasteLog.day >= since)) or 0) / 4
    e = elasticity(db, cafe.id)

    def run(p: float, staff: int, buffer: float) -> dict:
        demand_factor = (1 + p / 100) ** e["value"]
        served = lost = hours = 0.0
        for day in fc["horizon"]:
            for row in day["grid"]:
                orders = float(row.sum()) / items_per_order * demand_factor
                cap = staff * ORDERS_PER_STAFF_HOUR
                served += min(orders, cap)
                lost += max(0.0, orders - cap)
                hours += 1
        stockout = max(0.0, -buffer) / 100 * 0.6  # share of sales missed when shelves run short
        served_after = served * (1 - stockout)
        revenue = served_after * avg_bill * (1 + p / 100)
        food = served_after * avg_cost
        wages = staff * hours * wage
        waste = weekly_waste * max(0.2, 1 + buffer / 100 * 1.5)
        return {"orders": round(served_after), "lost_orders": round(lost + served * stockout),
                "revenue": round(revenue), "food_cost": round(food), "wages": round(wages), "waste": round(waste),
                "profit": round(revenue - food - wages - waste)}

    current_staff = _current_staff(db, cafe.id)
    return {
        "ready": True, "elasticity": e, "orders_per_staff_hour": ORDERS_PER_STAFF_HOUR,
        "current": run(0, current_staff, 0), "current_staff": current_staff,
        "scenario": run(price_change, staff_per_shift, stock_buffer),
    }


def _items_per_order(db: Session, cafe_id: int) -> float:
    sales = load_sales(db, cafe_id, days=28)
    if not len(sales.order_ids):
        return 1.5
    return float(sales.qty.sum() / len(set(sales.order_ids.tolist())))


def _current_staff(db: Session, cafe_id: int) -> int:
    today = date.today()
    shifts = db.scalars(select(Shift).where(Shift.cafe_id == cafe_id, Shift.starts_at >= today - timedelta(days=7),
                                            Shift.starts_at < today)).all()
    if not shifts:
        return 3
    hours = sum((s.ends_at - s.starts_at).total_seconds() / 3600 for s in shifts)
    return max(1, round(hours / (7 * 15)))
