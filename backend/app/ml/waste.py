"""Waste: stock likely to spoil before it's used, what to order, and how much to bake tomorrow."""
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..models import Cafe, Ingredient, MenuItem, RecipeLine, WasteLog
from .forecast import forecast


def _q(value: float, unit: str) -> float:
    """Whole numbers for things you count, one decimal for weights and volumes."""
    return round(value) if unit == "pcs" else round(value, 1)


def _daily_use(fc: dict, items: list[MenuItem]) -> list[dict[int, float]]:
    """Expected ingredient use for each of the next seven days."""
    by_id = {m.id: m for m in items}
    out = []
    for day in fc["horizon"]:
        use: dict[int, float] = {}
        for k, iid in enumerate(fc["item_ids"]):
            units = float(day["grid"][:, k].sum()) if len(day["hours"]) else 0.0
            for r in by_id[iid].recipe:
                use[r.ingredient_id] = use.get(r.ingredient_id, 0) + units * r.quantity
        out.append(use)
    return out


def plan(db: Session, cafe: Cafe) -> dict:
    fc = forecast(db, cafe)
    ingredients = db.scalars(select(Ingredient).where(Ingredient.cafe_id == cafe.id).order_by(Ingredient.name)).all()
    today = date.today()
    history = db.execute(select(WasteLog.day, func.sum(WasteLog.cost)).where(
        WasteLog.cafe_id == cafe.id, WasteLog.day >= today - timedelta(days=30)).group_by(WasteLog.day)
        .order_by(WasteLog.day)).all()
    by_reason = db.execute(select(WasteLog.name, func.sum(WasteLog.cost)).where(
        WasteLog.cafe_id == cafe.id, WasteLog.day >= today - timedelta(days=30)).group_by(WasteLog.name)
        .order_by(func.sum(WasteLog.cost).desc())).all()
    result = {
        "ready": fc.get("ready", False),
        "history": [{"date": d.isoformat(), "cost": round(c, 2)} for d, c in history],
        "by_ingredient": [{"name": n, "cost": round(c, 2)} for n, c in by_reason],
        "at_risk": [], "reorder": [], "bakes": [],
    }
    if not fc.get("ready"):
        result["reason"] = fc.get("reason")
        return result

    items = db.scalars(select(MenuItem).where(MenuItem.cafe_id == cafe.id)
                       .options(selectinload(MenuItem.recipe).selectinload(RecipeLine.ingredient))).all()
    daily = _daily_use(fc, items)
    for g in ingredients:
        need = [d.get(g.id, 0.0) for d in daily]
        if g.batch_expires:
            days_left = max(0, (g.batch_expires - today).days)
            use_before = need[0] * 0.5 + sum(need[1:days_left + 1]) if days_left else need[0] * 0.5
            spare = g.stock - use_before
            if spare > 0.05 * max(g.stock, 1) and days_left <= 3:
                result["at_risk"].append({
                    "name": g.name, "unit": g.unit, "quantity": _q(spare, g.unit), "value": round(spare * g.cost_per_unit, 2),
                    "expires": g.batch_expires.isoformat(), "days_left": days_left,
                    "advice": "Use it today" if days_left <= 1 else f"Use it in the next {days_left} days",
                })
        three_days = sum(need[:3])
        if g.stock < three_days or g.stock <= g.reorder_level:
            order = max(0.0, sum(need[:4]) - g.stock)
            if order > 0:
                result["reorder"].append({"ingredient_id": g.id, "name": g.name, "unit": g.unit, "stock": _q(g.stock, g.unit),
                                          "need_3_days": _q(three_days, g.unit), "order": _q(order, g.unit),
                                          "cost": round(order * g.cost_per_unit, 2)})
    result["at_risk"].sort(key=lambda r: -r["value"])

    tomorrow = fc["horizon"][0]
    for k, iid in enumerate(fc["item_ids"]):
        item = next(m for m in items if m.id == iid)
        if not item.batch_baked or not tomorrow["hours"]:
            continue
        col = tomorrow["grid"][:, k]
        morning = sum(v for h, v in zip(tomorrow["hours"], col) if h < 14)
        afternoon = float(col.sum()) - morning
        result["bakes"].append({"name": item.name, "morning": round(morning), "afternoon": round(afternoon),
                                "total": round(float(col.sum()))})
    return result
