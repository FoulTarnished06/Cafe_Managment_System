"""Stock in the kitchen: logging waste, counting stock, suppliers and purchase orders, and how long orders take."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..ml.waste import plan
from ..models import Cafe, Ingredient, Order, PurchaseOrder, StockCount, Supplier, User, WasteLog
from ..security import admin_only, any_staff

router = APIRouter(tags=["kitchen"])
WASTE_REASONS = ("expired", "spoiled", "dropped or spilt", "made wrong", "unsold bake", "other")


def own(db: Session, model, obj_id: int, user: User):
    obj = db.get(model, obj_id)
    if not obj or obj.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    return obj


@router.get("/api/staff/ingredients")
def ingredients(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Ingredient).where(Ingredient.cafe_id == user.cafe_id).order_by(Ingredient.name))
    return [{"id": g.id, "name": g.name, "unit": g.unit, "stock": round(g.stock, 2)} for g in rows]


# ---------- Waste, logged by whoever threw it out ----------

class WasteIn(BaseModel):
    ingredient_id: int
    quantity: float = Field(gt=0)
    reason: str = Field(pattern="^(" + "|".join(WASTE_REASONS) + ")$")


@router.post("/api/staff/waste")
def log_waste(data: WasteIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    g = own(db, Ingredient, data.ingredient_id, user)
    qty = min(data.quantity, g.stock) if g.stock > 0 else data.quantity
    g.stock = max(0.0, g.stock - data.quantity)
    w = WasteLog(cafe_id=user.cafe_id, ingredient_id=g.id, name=g.name, quantity=round(qty, 2), unit=g.unit,
                 cost=round(qty * g.cost_per_unit, 2), reason=data.reason, day=date.today(), user_id=user.id)
    db.add(w)
    db.commit()
    return {"name": g.name, "quantity": w.quantity, "unit": g.unit, "cost": w.cost, "stock": round(g.stock, 2)}


@router.get("/api/staff/waste")
def recent_waste(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(WasteLog).where(WasteLog.cafe_id == user.cafe_id, WasteLog.day >= date.today() - timedelta(days=6))
                      .order_by(WasteLog.day.desc(), WasteLog.id.desc()).limit(40))
    return [{"id": w.id, "day": w.day.isoformat(), "name": w.name, "quantity": w.quantity, "unit": w.unit, "cost": w.cost,
             "reason": w.reason} for w in rows]


# ---------- Stock counts ----------

class CountLine(BaseModel):
    ingredient_id: int
    counted: float = Field(ge=0)


class CountIn(BaseModel):
    counts: list[CountLine] = Field(min_length=1, max_length=300)


@router.post("/api/staff/stock-count")
def count_stock(data: CountIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    """Record what's really on the shelf. The difference from the expected stock is kept, and the count becomes the stock."""
    out = []
    for c in data.counts:
        g = own(db, Ingredient, c.ingredient_id, user)
        diff = c.counted - g.stock
        db.add(StockCount(cafe_id=user.cafe_id, ingredient_id=g.id, user_id=user.id, expected=round(g.stock, 2),
                          counted=c.counted, value=round(diff * g.cost_per_unit, 2)))
        out.append({"name": g.name, "unit": g.unit, "expected": round(g.stock, 2), "counted": c.counted, "difference": round(diff, 2),
                    "value": round(diff * g.cost_per_unit, 2)})
        g.stock = c.counted
    db.commit()
    return {"lines": out, "value": round(sum(l["value"] for l in out), 2)}


@router.get("/api/admin/stock-counts")
def count_history(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(StockCount).where(StockCount.cafe_id == user.cafe_id)
                      .options(selectinload(StockCount.ingredient), selectinload(StockCount.user))
                      .order_by(StockCount.counted_at.desc()).limit(100))
    return [{"id": s.id, "at": s.counted_at.isoformat(), "name": s.ingredient.name if s.ingredient else "",
             "unit": s.ingredient.unit if s.ingredient else "", "expected": s.expected, "counted": s.counted,
             "difference": round(s.counted - s.expected, 2), "value": s.value, "by": s.user.name if s.user else ""}
            for s in rows]


# ---------- How long orders take ----------

@router.get("/api/staff/kitchen-times")
def kitchen_times(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    start = datetime.combine(date.today(), datetime.min.time())
    rows = db.scalars(select(Order).where(Order.cafe_id == user.cafe_id, Order.created_at >= start,
                                          Order.ready_at.is_not(None))).all()
    mins = sorted((o.ready_at - o.created_at).total_seconds() / 60 for o in rows if o.ready_at >= o.created_at)
    if not mins:
        return {"count": 0, "average": None, "slowest": None}
    return {"count": len(mins), "average": round(sum(mins) / len(mins), 1), "slowest": round(mins[-1], 1)}


# ---------- Suppliers and purchase orders ----------

class SupplierIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=240)


def supplier_out(s: Supplier) -> dict:
    return {"id": s.id, "name": s.name, "phone": s.phone, "email": s.email, "notes": s.notes}


@router.get("/api/admin/suppliers")
def suppliers(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Supplier).where(Supplier.cafe_id == user.cafe_id).order_by(Supplier.name))
    return [supplier_out(s) for s in rows]


@router.post("/api/admin/suppliers")
def add_supplier(data: SupplierIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    s = Supplier(cafe_id=user.cafe_id, **data.model_dump())
    db.add(s)
    db.commit()
    return supplier_out(s)


@router.put("/api/admin/suppliers/{supplier_id}")
def edit_supplier(supplier_id: int, data: SupplierIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    s = own(db, Supplier, supplier_id, user)
    for k, v in data.model_dump().items():
        setattr(s, k, v)
    db.commit()
    return supplier_out(s)


@router.delete("/api/admin/suppliers/{supplier_id}")
def delete_supplier(supplier_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    db.delete(own(db, Supplier, supplier_id, user))
    db.commit()
    return {"ok": True}


def po_out(p: PurchaseOrder) -> dict:
    return {"id": p.id, "supplier_id": p.supplier_id, "supplier": p.supplier.name if p.supplier else None,
            "supplier_phone": p.supplier.phone if p.supplier else "", "status": p.status, "lines": p.lines, "total": p.total,
            "created_at": p.created_at.isoformat(), "sent_at": p.sent_at.isoformat() if p.sent_at else None,
            "received_at": p.received_at.isoformat() if p.received_at else None}


def _pos(db: Session, cafe_id: int, *where):
    return db.scalars(select(PurchaseOrder).where(PurchaseOrder.cafe_id == cafe_id, *where)
                      .options(selectinload(PurchaseOrder.supplier)).order_by(PurchaseOrder.created_at.desc())).all()


@router.get("/api/admin/purchase-orders")
def purchase_orders(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    return [po_out(p) for p in _pos(db, user.cafe_id, PurchaseOrder.created_at >= datetime.now() - timedelta(days=60))]


@router.post("/api/admin/purchase-orders/from-reorders")
def from_reorders(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    """Draft one purchase order per supplier from today's reorder suggestions. Ingredients without a supplier
    go on a draft with no supplier, to assign."""
    cafe = db.get(Cafe, user.cafe_id)
    suggestions = plan(db, cafe).get("reorder", [])
    if not suggestions:
        raise HTTPException(409, "Nothing needs reordering today.")
    by_id = {g.id: g for g in db.scalars(select(Ingredient).where(Ingredient.cafe_id == user.cafe_id))}
    groups: dict[int | None, list[dict]] = {}
    for r in suggestions:
        g = by_id.get(r["ingredient_id"])
        if g:
            groups.setdefault(g.supplier_id, []).append({"ingredient_id": g.id, "name": g.name, "unit": g.unit,
                                                         "quantity": r["order"], "cost": round(r["order"] * g.cost_per_unit, 2)})
    made = []
    for supplier_id, lines in groups.items():
        p = PurchaseOrder(cafe_id=user.cafe_id, supplier_id=supplier_id, lines=lines, total=round(sum(l["cost"] for l in lines), 2))
        db.add(p)
        made.append(p)
    db.commit()
    return [po_out(p) for p in _pos(db, user.cafe_id, PurchaseOrder.id.in_([p.id for p in made]))]


class POLine(BaseModel):
    ingredient_id: int
    quantity: float = Field(gt=0)


class POIn(BaseModel):
    supplier_id: int | None = None
    lines: list[POLine] = Field(min_length=1, max_length=100)


@router.post("/api/admin/purchase-orders")
def new_po(data: POIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    p = PurchaseOrder(cafe_id=user.cafe_id, lines=[], total=0)
    db.add(p)
    db.flush()
    return edit_po(p.id, data, user, db)


@router.put("/api/admin/purchase-orders/{po_id}")
def edit_po(po_id: int, data: POIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    p = own(db, PurchaseOrder, po_id, user)
    if p.status != "draft":
        raise HTTPException(409, "Only a draft can be changed.")
    if data.supplier_id:
        own(db, Supplier, data.supplier_id, user)
    lines = []
    for l in data.lines:
        g = own(db, Ingredient, l.ingredient_id, user)
        lines.append({"ingredient_id": g.id, "name": g.name, "unit": g.unit, "quantity": l.quantity, "cost": round(l.quantity * g.cost_per_unit, 2)})
    p.supplier_id, p.lines, p.total = data.supplier_id, lines, round(sum(l["cost"] for l in lines), 2)
    db.commit()
    return po_out(_pos(db, user.cafe_id, PurchaseOrder.id == p.id)[0])


class StatusIn(BaseModel):
    status: str = Field(pattern="^(sent|received|cancelled)$")


@router.post("/api/admin/purchase-orders/{po_id}/status")
def po_status(po_id: int, data: StatusIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    """Mark an order sent, cancel it, or receive it: receiving adds each quantity to stock with a fresh use-by date."""
    p = own(db, PurchaseOrder, po_id, user)
    allowed = {"sent": ("draft",), "cancelled": ("draft", "sent"), "received": ("draft", "sent")}
    if p.status not in allowed[data.status]:
        raise HTTPException(409, f"An order that is {p.status} can't be marked {data.status}.")
    if data.status == "sent" and not p.supplier_id:
        raise HTTPException(422, "Pick a supplier before sending.")
    p.status = data.status
    if data.status == "sent":
        p.sent_at = datetime.now()
    if data.status == "received":
        p.received_at = datetime.now()
        for l in p.lines:
            g = db.get(Ingredient, l["ingredient_id"])
            if g and g.cafe_id == user.cafe_id:
                g.stock += l["quantity"]
                g.batch_expires = date.today() + timedelta(days=g.shelf_life_days)
    db.commit()
    return po_out(_pos(db, user.cafe_id, PurchaseOrder.id == p.id)[0])
