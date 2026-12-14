"""Turn database rows into plain dicts for the API."""
from .library import LAYOUTS, SECTIONS, credit_line
from .models import PAGE_FIELDS, Cafe, CafeTable, Ingredient, MenuItem, Order, Reservation, Shift, User

THEMES = {"editorial-motion", "editorial", "editorial-green", "green", "homely", "irani", "terminal",
          # added in v2
          "minimalism", "brutalism", "constructivism", "swiss", "editorial-style", "hand-drawn", "retro", "flat", "bento"}


def page_values(c: Cafe, draft: bool = False) -> dict:
    """The page settings as published, or with the admin's unpublished draft laid over them."""
    values = {k: getattr(c, k) for k in PAGE_FIELDS}
    if draft and c.draft:
        values.update({k: v for k, v in c.draft.items() if k in PAGE_FIELDS})
    return values


def cafe_public(c: Cafe, draft: bool = False, menu_photos=()) -> dict:
    p = page_values(c, draft)
    hero, story = p["hero_photos"] or [], p["story_photos"] or []
    return {
        "id": c.id, "slug": c.slug, "name": c.name, "tagline": p["tagline"], "about": p["about"],
        "story_title": p["story_title"], "story_text": p["story_text"], "address": c.address,
        "email": c.email, "phone": c.phone, "currency": c.currency, "hours": c.hours,
        "theme": p["theme"] if p["theme"] in THEMES else "editorial-motion",
        "layout": p["layout"] if p["layout"] in LAYOUTS else "photo-first",
        "sections": [s for s in (p["sections"] or []) if s in SECTIONS],
        "hero_photos": hero, "story_photos": story,
        "photo_credits": p["photo_credits"], "library_credits": credit_line([*hero, *story, *menu_photos]),
        "booking_minutes": c.booking_minutes, "gst_rate": c.gst_rate if c.gst_rate is not None else 5.0,
        "gst_included": c.gst_included is not False, "gstin": c.gstin or "", "takeaway": c.takeaway is not False,
        "booking_deposit": c.booking_deposit if c.booking_deposit is not None else 100,
        "loyalty_stamps": c.loyalty_stamps or 0, "loyalty_reward": c.loyalty_reward or "",
    }


def item_public(i: MenuItem) -> dict:
    return {
        "id": i.id, "name": i.name, "description": i.description, "category": i.category,
        "price": i.price, "photo": i.photo, "available": i.available, "sort": i.sort,
        "diet": i.diet or "", "allergens": i.allergens or [], "options": i.options or [],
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
        "low": g.stock <= g.reorder_level, "supplier_id": g.supplier_id,
    }


def table_out(t: CafeTable) -> dict:
    return {"id": t.id, "number": t.number, "seats": t.seats, "token": t.token}


def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "job_title": u.job_title,
            "hourly_wage": u.hourly_wage, "active": u.active, "phone": u.phone or "",
            "availability": u.availability, "invited": bool(u.invite_token)}


def shift_out(s: Shift) -> dict:
    return {"id": s.id, "user_id": s.user_id, "name": s.user.name if s.user else "",
            "starts_at": s.starts_at.isoformat(), "ends_at": s.ends_at.isoformat()}


def reservation_out(r: Reservation) -> dict:
    return {"id": r.id, "name": r.name, "phone": r.phone, "guests": r.guests,
            "starts_at": r.starts_at.isoformat(), "status": r.status,
            "table": r.table.number if r.table else None, "deposit": r.deposit or 0, "deposit_left": r.deposit_left or 0,
            "deposit_refunded": r.deposit_refunded or 0,
            "account": r.customer_id is not None}


def order_out(o: Order) -> dict:
    return {
        "id": o.id, "table": o.table.number if o.table else None, "status": o.status,
        "total": round(o.total, 2), "paid": o.paid, "payment_method": o.payment_method, "note": o.note,
        "created_at": o.created_at.isoformat(), "updated_at": o.updated_at.isoformat(),
        "kind": o.kind or "table", "customer_name": o.customer_name or "", "customer_phone": o.customer_phone or "",
        "pickup_at": o.pickup_at.isoformat() if o.pickup_at else None,
        "ready_at": o.ready_at.isoformat() if o.ready_at else None,
        "discount": round(o.discount or 0, 2), "discount_note": o.discount_note or "", "tax": round(o.tax or 0, 2),
        "amount_paid": round(o.amount_paid or 0, 2), "due": round(max(0, o.total - (o.amount_paid or 0)), 2),
        "lines": [{"id": l.id, "item_id": l.item_id, "name": l.name, "quantity": l.quantity, "unit_price": l.unit_price,
                   "options": l.options or [], "voided": bool(l.voided), "void_reason": l.void_reason or ""}
                  for l in o.lines],
    }
