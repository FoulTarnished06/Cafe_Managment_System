"""Add-on suggestions from what this cafe's customers actually order together (market-basket lift)."""
import time
from collections import defaultdict

from sqlalchemy.orm import Session

from .data import load_sales, menu

_CACHE: dict[int, tuple[float, dict]] = {}
TTL_SECONDS = 1800
MIN_TOGETHER = 20  # pairs seen fewer times than this are ignored as noise


def _rules(db: Session, cafe_id: int) -> dict:
    hit = _CACHE.get(cafe_id)
    if hit and time.time() - hit[0] < TTL_SECONDS:
        return hit[1]
    sales = load_sales(db, cafe_id, days=90)
    baskets: dict[int, set[int]] = defaultdict(set)
    for o, i in zip(sales.order_ids.tolist(), sales.item_ids.tolist()):
        baskets[o].add(i)
    n = len(baskets) or 1
    single: dict[int, int] = defaultdict(int)
    pair: dict[tuple[int, int], int] = defaultdict(int)
    for items in baskets.values():
        for a in items:
            single[a] += 1
            for b in items:
                if a != b:
                    pair[(a, b)] += 1
    rules: dict[int, list[tuple[int, float, float]]] = defaultdict(list)
    for (a, b), together in pair.items():
        if together < MIN_TOGETHER:
            continue
        confidence = together / single[a]          # share of orders with a that also have b
        lift = confidence / (single[b] / n)        # how much more often than by chance
        if lift > 1.15:
            rules[a].append((b, confidence, lift))
    data = {"rules": rules, "orders": len(baskets)}
    _CACHE[cafe_id] = (time.time(), data)
    return data


def suggest(db: Session, cafe_id: int, cart: list[int]) -> dict | None:
    if not cart:
        return None
    data = _rules(db, cafe_id)
    available = {m.id: m for m in menu(db, cafe_id) if m.available}
    best = None
    for a in cart:
        for b, confidence, lift in data["rules"].get(a, []):
            if b in cart or b not in available:
                continue
            score = confidence * lift
            if not best or score > best[0]:
                best = (score, a, b, confidence)
    if not best:
        return None
    _, a, b, confidence = best
    item, base = available[b], available.get(a)
    return {
        "item_id": item.id, "name": item.name, "price": item.price, "photo": item.photo,
        "reason": f"{round(confidence * 100)}% of people who order {base.name.lower() if base else 'this'} add it",
    }


def top_pairs(db: Session, cafe_id: int, limit: int = 6) -> list[dict]:
    data = _rules(db, cafe_id)
    names = {m.id: m.name for m in menu(db, cafe_id)}
    flat = [(a, b, c, l) for a, rs in data["rules"].items() for b, c, l in rs if a in names and b in names]
    flat.sort(key=lambda r: -r[2] * r[3])
    seen, out = set(), []
    for a, b, c, l in flat:
        key = frozenset((a, b))
        if key in seen:
            continue
        seen.add(key)
        out.append({"item": names[a], "with": names[b], "share": round(c * 100), "lift": round(l, 1)})
        if len(out) == limit:
            break
    return out
