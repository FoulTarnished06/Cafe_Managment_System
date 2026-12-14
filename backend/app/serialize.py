"""Turn database rows into plain dicts for the API."""
from .models import Cafe, CafeTable, Ingredient, MenuItem, Order, Reservation, Shift, User

THEMES = {"editorial-motion", "editorial", "editorial-green", "green", "homely", "irani", "terminal"}


def cafe_public(c: Cafe) -> dict:
    return {
        "id": c.id, "slug": c.slug, "name": c.name, "tagline": c.tagline, "about": c.about,
        "story_title": c.story_title, "story_text": c.story_text, "address": c.address,
        "email": c.email, "phone": c.phone, "currency": c.currency, "hours": c.hours,
        "theme": c.theme if c.theme in THEMES else "editorial-motion",
        "hero_photos": c.hero_photos or [], "story_photos": c.story_photos or [],
        "photo_credits": c.photo_credits, "booking_minutes": c.booking_minutes,
    }


def item_public(i: MenuItem) -> dict:
    return {
        "id": i.id, "name": i.name, "description": i.description, "category": i.category,
        "price": i.price, "photo": i.photo, "available": i.available, "sort": i.sort,
    }


def item_admin(i: MenuItem) -> dict:
    cost = sum(r.quantity * r.ingredient.cost_per_unit for r in i.recipe)
    return {
        **item_public(i), "batch_baked": i.batch_baked, "cost": round(cost, 2),
        "recipe": [{"ingredient_id": r.ingredient_id, "name": r.ingredient.name, "unit": r.ingredient.unit,
                    "quantity": r.quantity} for r in i.recipe],
    }


def ingredient_out(g: Ingredient) -> dict:
    return {
        "id": g.id, "name": g.name, "unit": g.unit, "stock": round(g.stock, 2),
        "reorder_level": g.reorder_level, "cost_per_unit": g.cost_per_unit,
        "shelf_life_days": g.shelf_life_days,
        "batch_expires": g.batch_expires.isoformat() if g.batch_expires else None,
        "low": g.stock <= g.reorder_level,
    }


def table_out(t: CafeTable) -> dict:
    return {"id": t.id, "number": t.number, "seats": t.seats, "token": t.token}


def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "job_title": u.job_title,
            "hourly_wage": u.hourly_wage, "active": u.active}


def shift_out(s: Shift) -> dict:
    return {"id": s.id, "user_id": s.user_id, "name": s.user.name if s.user else "",
            "starts_at": s.starts_at.isoformat(), "ends_at": s.ends_at.isoformat()}


def reservation_out(r: Reservation) -> dict:
    return {"id": r.id, "name": r.name, "phone": r.phone, "guests": r.guests,
            "starts_at": r.starts_at.isoformat(), "status": r.status,
            "table": r.table.number if r.table else None}


def order_out(o: Order) -> dict:
    return {
        "id": o.id, "table": o.table.number if o.table else None, "status": o.status,
        "total": round(o.total, 2), "paid": o.paid, "payment_method": o.payment_method, "note": o.note,
        "created_at": o.created_at.isoformat(), "updated_at": o.updated_at.isoformat(),
        "lines": [{"item_id": l.item_id, "name": l.name, "quantity": l.quantity, "unit_price": l.unit_price}
                  for l in o.lines],
    }
