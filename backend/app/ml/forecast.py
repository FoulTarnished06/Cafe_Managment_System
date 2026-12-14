"""Demand forecast: how many of each item will sell in each open hour of the next seven days.

One gradient-boosted model per cafe (Poisson loss, since sales are counts), trained on hourly item counts
with day of week, hour, item, trend and price as features. Accuracy is measured on the last 14 days,
held out from training, against the simple rule "same as the same weekday last week".
"""
import time
from datetime import date, datetime, timedelta

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sqlalchemy.orm import Session

from ..models import Cafe
from .data import load_sales, menu, open_hours

_CACHE: dict[int, tuple[float, dict]] = {}
TTL_SECONDS = 1800
HOLDOUT_DAYS = 14


def _grid(sales, item_ids: list[int], start: date, end: date):
    """Hourly counts for every item, including the hours where it didn't sell."""
    idx = {iid: k for k, iid in enumerate(item_ids)}
    days = (end - start).days
    counts = np.zeros((days, 24, len(item_ids)))
    prices = np.zeros((days, len(item_ids)))
    for when, iid, q, p in zip(sales.when, sales.item_ids.tolist(), sales.qty.tolist(), sales.price.tolist()):
        d = (when.date() - start).days
        if 0 <= d < days and iid in idx:
            counts[d, when.hour, idx[iid]] += q
            prices[d, idx[iid]] = p
    return counts, prices


def _features(day_index: int, day: date, hour: int, item: int, log_price: float, n_days: int) -> list[float]:
    return [item, day.weekday(), hour, 1.0 if day.weekday() >= 5 else 0.0, day_index / max(n_days, 1), log_price]


def _train(db: Session, cafe: Cafe) -> dict:
    items = menu(db, cafe.id)
    item_ids = [m.id for m in items]
    today = date.today()
    sales = load_sales(db, cafe.id, days=120, until=datetime.combine(today, datetime.min.time()))
    if len(sales.when) < 500 or not item_ids:
        return {"ready": False, "reason": "Forecasts start once the cafe has about two weeks of orders."}
    start = min(sales.when).date()
    counts, prices = _grid(sales, item_ids, start, today)
    n_days = counts.shape[0]
    current = np.array([m.price for m in items])
    # Fill days with no sale of an item with its last known price (or today's).
    for k in range(len(item_ids)):
        last = current[k]
        for d in range(n_days - 1, -1, -1):
            if prices[d, k]:
                last = prices[d, k]
            else:
                prices[d, k] = last

    X, y, day_of = [], [], []
    for d in range(n_days):
        day = start + timedelta(days=d)
        for h in open_hours(cafe.hours, day) or range(8, 23):
            for k in range(len(item_ids)):
                X.append(_features(d, day, h, k, float(np.log(prices[d, k] or 1)), n_days))
                y.append(counts[d, h, k])
                day_of.append(d)
    X, y, day_of = np.array(X), np.array(y), np.array(day_of)

    model = lambda: HistGradientBoostingRegressor(loss="poisson", max_iter=250, learning_rate=0.08,
                                                  categorical_features=[0], random_state=0)
    cut = n_days - HOLDOUT_DAYS
    train, test = day_of < cut, day_of >= cut
    check = model().fit(X[train], y[train])
    pred = check.predict(X[test])
    # Accuracy is judged on daily totals per item, which is what the cafe plans with.
    def daily(values, mask):
        out = {}
        for v, d, k in zip(values, day_of[mask], X[mask][:, 0]):
            out[(d, k)] = out.get((d, k), 0) + v
        return out
    actual_d, pred_d = daily(y[test], test), daily(pred, test)
    naive_d = {(d, k): counts[d - 7, :, int(k)].sum() for (d, k) in actual_d}
    total = sum(actual_d.values()) or 1
    wape = sum(abs(pred_d[key] - actual_d[key]) for key in actual_d) / total
    naive = sum(abs(naive_d[key] - actual_d[key]) for key in actual_d) / total

    final = model().fit(X, y)
    horizon = []
    for ahead in range(1, 8):
        day = today + timedelta(days=ahead)
        d_index = n_days - 1 + ahead
        hours = open_hours(cafe.hours, day)
        rows = [_features(d_index, day, h, k, float(np.log(current[k] or 1)), n_days)
                for h in hours for k in range(len(item_ids))]
        values = final.predict(np.array(rows)) if rows else np.array([])
        grid = values.reshape(len(hours), len(item_ids)) if rows else np.zeros((0, len(item_ids)))
        horizon.append({"date": day, "hours": hours, "grid": grid})

    return {
        "ready": True, "items": items, "item_ids": item_ids, "horizon": horizon,
        "accuracy": {"model_error": round(wape * 100, 1), "naive_error": round(naive * 100, 1),
                     "days_checked": HOLDOUT_DAYS, "trained_on_days": n_days},
        "history_daily_orders": counts.sum(axis=(1, 2))[-28:].tolist(),
    }


def forecast(db: Session, cafe: Cafe) -> dict:
    hit = _CACHE.get(cafe.id)
    if hit and time.time() - hit[0] < TTL_SECONDS:
        return hit[1]
    data = _train(db, cafe)
    _CACHE[cafe.id] = (time.time(), data)
    return data


def clear(cafe_id: int) -> None:
    _CACHE.pop(cafe_id, None)

