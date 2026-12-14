"""Dashboard numbers and the ML features, for the admin portal; and the add-on suggestion for customers."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..ml import forecast as fc_mod
from ..ml.recommend import suggest, top_pairs
from ..ml.simulate import simulate
from ..ml.waste import plan
from ..models import Cafe, Order, OrderLine, User, WasteLog
from ..security import admin_only
from .public import table_by_token

router = APIRouter(tags=["insights"])


def _day(d: date) -> datetime:
    return datetime.combine(d, datetime.min.time())


@router.get("/api/admin/overview")
def overview(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cid, now = user.cafe_id, datetime.now()
    today, last_week = date.today(), date.today() - timedelta(days=7)

    def totals(start: datetime, end: datetime) -> dict:
        rev, cost, n = db.execute(select(func.sum(Order.total), func.sum(Order.cost), func.count(Order.id))
                                  .where(Order.cafe_id == cid, Order.created_at >= start, Order.created_at < end)).one()
        rev, cost = float(rev or 0), float(cost or 0)
        return {"revenue": round(rev), "orders": n, "avg_bill": round(rev / n) if n else 0,
                "margin": round((rev - cost) / rev * 100, 1) if rev else 0}

    now_t = totals(_day(today), now)
    then_t = totals(_day(last_week), now - timedelta(days=7))
    waste_today = db.scalar(select(func.sum(WasteLog.cost)).where(WasteLog.cafe_id == cid, WasteLog.day == today - timedelta(days=1))) or 0
    waste_before = db.scalar(select(func.sum(WasteLog.cost)).where(WasteLog.cafe_id == cid, WasteLog.day == last_week - timedelta(days=1))) or 0

    hourly = {}
    for label, d in (("today", today), ("last_week", last_week)):
        rows = db.execute(select(Order.created_at, Order.total).where(
            Order.cafe_id == cid, Order.created_at >= _day(d), Order.created_at < _day(d + timedelta(days=1)))).all()
        buckets = [0.0] * 24
        for at, total in rows:
            buckets[at.hour] += total
        hourly[label] = [round(v) for v in buckets]

    daily_rows = db.execute(select(Order.created_at, Order.total).where(
        Order.cafe_id == cid, Order.created_at >= _day(today - timedelta(days=29)))).all()
    daily = {}
    for at, total in daily_rows:
        daily[at.date()] = daily.get(at.date(), 0) + total
    revenue_30 = [{"date": (today - timedelta(days=29 - i)).isoformat(),
                   "revenue": round(daily.get(today - timedelta(days=29 - i), 0))} for i in range(30)]

    top = db.execute(select(OrderLine.name, func.sum(OrderLine.quantity), func.sum(OrderLine.quantity * OrderLine.unit_price),
                            func.sum(OrderLine.quantity * OrderLine.unit_cost))
                     .join(Order, Order.id == OrderLine.order_id)
                     .where(Order.cafe_id == cid, Order.created_at >= _day(today - timedelta(days=29)))
                     .group_by(OrderLine.name).order_by(func.sum(OrderLine.quantity * OrderLine.unit_price).desc())).all()
    return {
        "today": now_t, "same_time_last_week": then_t,
        "waste": {"yesterday": round(float(waste_today)), "week_before": round(float(waste_before))},
        "hourly": hourly, "revenue_30": revenue_30,
        "items": [{"name": n, "sold": int(q), "revenue": round(r), "margin": round((r - c) / r * 100, 1) if r else 0}
                  for n, q, r, c in top],
        "pairs": top_pairs(db, cid),
    }


@router.get("/api/admin/forecast")
def get_forecast(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    fc = fc_mod.forecast(db, cafe)
    if not fc.get("ready"):
        return fc
    names = {m.id: m.name for m in fc["items"]}
    days = []
    for day in fc["horizon"]:
        hours = day["hours"]
        days.append({
            "date": day["date"].isoformat(), "hours": hours,
            "orders_by_hour": [round(float(day["grid"][i].sum()), 1) for i in range(len(hours))],
            "items": {names[iid]: round(float(day["grid"][:, k].sum())) for k, iid in enumerate(fc["item_ids"])} if hours else {},
        })
    return {"ready": True, "days": days, "accuracy": fc["accuracy"]}


@router.post("/api/admin/forecast/refresh")
def refresh_forecast(user: User = Depends(admin_only)) -> dict:
    fc_mod.clear(user.cafe_id)
    return {"ok": True}


@router.get("/api/admin/waste")
def get_waste(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    return plan(db, db.get(Cafe, user.cafe_id))


class SimIn(BaseModel):
    price_change: float = Field(ge=-30, le=50)
    staff_per_shift: int = Field(ge=1, le=20)
    stock_buffer: float = Field(ge=-30, le=60)


@router.post("/api/admin/simulate")
def run_simulation(data: SimIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    return simulate(db, db.get(Cafe, user.cafe_id), data.price_change, data.staff_per_shift, data.stock_buffer)


class SuggestIn(BaseModel):
    item_ids: list[int] = Field(max_length=60)


@router.post("/api/public/tables/{token}/suggest")
def suggest_addon(token: str, data: SuggestIn, db: Session = Depends(get_db)) -> dict:
    table = table_by_token(db, token)
    return {"suggestion": suggest(db, table.cafe_id, data.item_ids)}
