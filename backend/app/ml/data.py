"""Load a cafe's sales into arrays the models can use."""
from dataclasses import dataclass
from datetime import date, datetime, timedelta

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import MenuItem, Order, OrderLine


@dataclass
class Sales:
    order_ids: np.ndarray   # one row per order line
    item_ids: np.ndarray
    qty: np.ndarray
    price: np.ndarray
    when: list[datetime]


def load_sales(db: Session, cafe_id: int, days: int = 120, until: datetime | None = None) -> Sales:
    until = until or datetime.now()
    since = datetime.combine(until.date() - timedelta(days=days), datetime.min.time())
    rows = db.execute(
        select(OrderLine.order_id, OrderLine.item_id, OrderLine.quantity, OrderLine.unit_price, Order.created_at)
        .join(Order, Order.id == OrderLine.order_id)
        .where(Order.cafe_id == cafe_id, Order.created_at >= since, Order.created_at < until,
               OrderLine.item_id.is_not(None))
    ).all()
    if not rows:
        return Sales(np.array([]), np.array([]), np.array([]), np.array([]), [])
    o, i, q, p, w = zip(*rows)
    return Sales(np.array(o), np.array(i), np.array(q, dtype=float), np.array(p, dtype=float), list(w))


def menu(db: Session, cafe_id: int) -> list[MenuItem]:
    return list(db.scalars(select(MenuItem).where(MenuItem.cafe_id == cafe_id).order_by(MenuItem.sort, MenuItem.id)))


def open_hours(hours: list[dict], day: date) -> list[int]:
    """The whole hours a cafe is open on a day, e.g. 8..22. A closing time after midnight counts up to 23."""
    d = hours[day.weekday()] if hours and len(hours) == 7 else None
    if not d or d.get("closed") or not d.get("open") or not d.get("close"):
        return []
    start = int(d["open"][:2])
    end_h, end_m = int(d["close"][:2]), int(d["close"][3:5])
    end = 24 if end_h <= start else end_h + (1 if end_m else 0)
    return list(range(start, min(end, 24)))
