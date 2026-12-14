"""Reports: closing the day, expenses, profit and loss, the sales report, CSV exports and the payments list."""
import csv
import io
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import CloseOut, Expense, Order, Payment, TimeEntry, User
from ..security import admin_only, any_staff
from .people import hours_of

router = APIRouter(tags=["reports"])
CATEGORIES = ("rent", "utilities", "repairs", "marketing", "equipment", "supplies", "other")


def day_bounds(a: date, b: date) -> tuple[datetime, datetime]:
    return datetime.combine(a, time.min), datetime.combine(b + timedelta(days=1), time.min)


def payments_between(db: Session, cafe_id: int, a: date, b: date) -> list[Payment]:
    s, e = day_bounds(a, b)
    return db.scalars(select(Payment).where(Payment.cafe_id == cafe_id, Payment.created_at >= s, Payment.created_at < e)
                      .order_by(Payment.created_at.desc())).all()


def takings(pays: list[Payment]) -> dict:
    out = {"cash": 0.0, "upi": 0.0, "card": 0.0, "refunds": 0.0}
    for p in pays:
        if p.amount < 0:
            out["refunds"] += -p.amount
            out[p.method] = out.get(p.method, 0) + p.amount  # a refund comes out of that method's money
        else:
            out[p.method] = out.get(p.method, 0) + p.amount
    return {k: round(v, 2) for k, v in out.items()}


# ---------- Closing the day ----------

@router.get("/api/staff/close-out")
def close_out_view(day: date | None = None, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    d = day or date.today()
    pays = payments_between(db, user.cafe_id, d, d)
    done = db.scalar(select(CloseOut).where(CloseOut.cafe_id == user.cafe_id, CloseOut.day == d).options(selectinload(CloseOut.user)))
    s, e = day_bounds(d, d)
    open_bills = db.scalars(select(Order).where(Order.cafe_id == user.cafe_id, Order.paid.is_(False), Order.created_at >= s,
                                                Order.created_at < e)).all()
    t = takings(pays)
    return {"day": d.isoformat(), "expected": t, "total": round(t["cash"] + t["upi"] + t["card"], 2), "payments": len(pays),
            "open_bills": len(open_bills), "open_total": round(sum(o.total - (o.amount_paid or 0) for o in open_bills), 2),
            "closed": None if not done else {"counted_cash": done.counted_cash, "difference": done.difference, "note": done.note,
                                             "by": done.user.name if done.user else "", "at": done.created_at.isoformat()}}


class CloseIn(BaseModel):
    counted_cash: float = Field(ge=0)
    note: str = Field(default="", max_length=240)
    day: date | None = None


@router.post("/api/staff/close-out")
def close_day(data: CloseIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    d = data.day or date.today()
    if db.scalar(select(CloseOut.id).where(CloseOut.cafe_id == user.cafe_id, CloseOut.day == d)):
        raise HTTPException(409, "This day is already closed.")
    t = takings(payments_between(db, user.cafe_id, d, d))
    db.add(CloseOut(cafe_id=user.cafe_id, day=d, expected=t, counted_cash=data.counted_cash,
                    difference=round(data.counted_cash - t["cash"], 2), note=data.note.strip(), user_id=user.id))
    db.commit()
    return close_out_view(d, user, db)


@router.get("/api/admin/close-outs")
def close_outs(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(CloseOut).where(CloseOut.cafe_id == user.cafe_id).options(selectinload(CloseOut.user))
                      .order_by(CloseOut.day.desc()).limit(31)).all()
    return [{"day": c.day.isoformat(), "expected": c.expected, "counted_cash": c.counted_cash, "difference": c.difference,
             "note": c.note, "by": c.user.name if c.user else ""} for c in rows]


# ---------- Expenses ----------

class ExpenseIn(BaseModel):
    day: date
    category: str = Field(pattern="^(" + "|".join(CATEGORIES) + ")$")
    amount: float = Field(gt=0)
    note: str = Field(default="", max_length=240)


def expense_out(x: Expense) -> dict:
    return {"id": x.id, "day": x.day.isoformat(), "category": x.category, "amount": x.amount, "note": x.note}


@router.get("/api/admin/expenses")
def expenses(start: date | None = None, end: date | None = None, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    a = start or date.today().replace(day=1)
    b = end or date.today()
    rows = db.scalars(select(Expense).where(Expense.cafe_id == user.cafe_id, Expense.day >= a, Expense.day <= b)
                      .order_by(Expense.day.desc(), Expense.id.desc())).all()
    return [expense_out(x) for x in rows]


@router.post("/api/admin/expenses")
def add_expense(data: ExpenseIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    x = Expense(cafe_id=user.cafe_id, **data.model_dump())
    db.add(x)
    db.commit()
    return expense_out(x)


@router.delete("/api/admin/expenses/{expense_id}")
def delete_expense(expense_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    x = db.get(Expense, expense_id)
    if not x or x.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    db.delete(x)
    db.commit()
    return {"ok": True}


# ---------- The sales report and profit ----------

def period(start: date | None, end: date | None) -> tuple[date, date]:
    b = end or date.today()
    return start or b - timedelta(days=29), b


def paid_orders(db: Session, cafe_id: int, a: date, b: date) -> list[Order]:
    s, e = day_bounds(a, b)
    return db.scalars(select(Order).where(Order.cafe_id == cafe_id, Order.paid.is_(True), Order.created_at >= s, Order.created_at < e)
                      .options(selectinload(Order.lines))).all()


def build_report(db: Session, cafe_id: int, a: date, b: date) -> dict:
    orders = paid_orders(db, cafe_id, a, b)
    sales = sum(o.total for o in orders)
    tax = sum(o.tax or 0 for o in orders)
    cost = sum(o.cost or 0 for o in orders)
    s, e = day_bounds(a, b)
    entries = db.scalars(select(TimeEntry).where(TimeEntry.cafe_id == cafe_id, TimeEntry.clock_in >= s, TimeEntry.clock_in < e,
                                                 TimeEntry.clock_out.is_not(None)).options(selectinload(TimeEntry.user))).all()
    staff_hours = sum(hours_of(t) for t in entries)
    wages = sum(hours_of(t) * (t.user.hourly_wage if t.user else 0) for t in entries)
    exp = db.scalars(select(Expense).where(Expense.cafe_id == cafe_id, Expense.day >= a, Expense.day <= b)).all()
    by_cat: dict[str, float] = defaultdict(float)
    for x in exp:
        by_cat[x.category] += x.amount
    refunds = -sum(p.amount for p in payments_between(db, cafe_id, a, b) if p.amount < 0)

    items: dict[str, dict] = {}
    hours = defaultdict(lambda: {"orders": 0, "sales": 0.0})
    days = defaultdict(lambda: {"orders": 0, "sales": 0.0})
    for o in orders:
        hours[o.created_at.hour]["orders"] += 1
        hours[o.created_at.hour]["sales"] += o.total
        d = o.created_at.date().isoformat()
        days[d]["orders"] += 1
        days[d]["sales"] += o.total
        for l in o.lines:
            if l.voided:
                continue
            it = items.setdefault(l.name, {"name": l.name, "quantity": 0, "sales": 0.0, "cost": 0.0})
            it["quantity"] += l.quantity
            it["sales"] += l.unit_price * l.quantity
            it["cost"] += l.unit_cost * l.quantity
    ranked = sorted(items.values(), key=lambda x: -x["sales"])
    for it in ranked:
        it["margin"] = round((1 - it["cost"] / it["sales"]) * 100) if it["sales"] else 0
        it["sales"], it["cost"] = round(it["sales"], 2), round(it["cost"], 2)
    net = sales - tax
    other = sum(by_cat.values())
    return {
        "start": a.isoformat(), "end": b.isoformat(), "orders": len(orders), "sales": round(sales, 2), "tax": round(tax, 2),
        "net_sales": round(net, 2), "average_bill": round(sales / len(orders), 2) if orders else 0, "refunds": round(refunds, 2),
        "profit": {"ingredients": round(cost, 2), "gross": round(net - cost, 2), "wages": round(wages, 2),
                   "expenses": {k: round(v, 2) for k, v in sorted(by_cat.items())}, "other": round(other, 2),
                   "result": round(net - cost - wages - other - refunds, 2)},
        "staff_hours": round(staff_hours, 1), "sales_per_staff_hour": round(sales / staff_hours, 2) if staff_hours else None,
        "items": ranked,
        "hours": [{"hour": h, "orders": v["orders"], "sales": round(v["sales"], 2)} for h, v in sorted(hours.items())],
        "days": [{"day": d, "orders": v["orders"], "sales": round(v["sales"], 2)} for d, v in sorted(days.items())],
    }


@router.get("/api/admin/report")
def report(start: date | None = None, end: date | None = None, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    a, b = period(start, end)
    if (b - a).days > 400:
        raise HTTPException(422, "Pick at most about a year at a time.")
    return build_report(db, user.cafe_id, a, b)


@router.get("/api/admin/report.csv")
def report_csv(kind: str = "days", start: date | None = None, end: date | None = None,
               user: User = Depends(admin_only), db: Session = Depends(get_db)) -> StreamingResponse:
    a, b = period(start, end)
    r = build_report(db, user.cafe_id, a, b)
    buf = io.StringIO()
    w = csv.writer(buf)
    if kind == "items":
        w.writerow(["Item", "Sold", "Sales", "Ingredient cost", "Kept (%)"])
        for it in r["items"]:
            w.writerow([it["name"], it["quantity"], it["sales"], it["cost"], it["margin"]])
    else:
        w.writerow(["Day", "Orders", "Sales"])
        for d in r["days"]:
            w.writerow([d["day"], d["orders"], d["sales"]])
    name = f"{'items' if kind == 'items' else 'sales'}-{r['start']}-to-{r['end']}.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/api/admin/payments")
def payments(day: date | None = None, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    """One day's payments and refunds, with each bill's lines, so an item can be refunded."""
    d = day or date.today()
    pays = payments_between(db, user.cafe_id, d, d)
    ids = {i for p in pays for i in (p.order_ids or [])}
    orders = {o.id: o for o in db.scalars(select(Order).where(Order.id.in_(ids)).options(selectinload(Order.lines),
                                                                                       selectinload(Order.table)))}
    out = []
    for p in pays:
        os_ = [orders[i] for i in (p.order_ids or []) if i in orders]
        out.append({"id": p.id, "at": p.created_at.isoformat(), "amount": p.amount, "method": p.method, "note": p.note,
                    "receipt": p.receipt_token, "receipt_no": p.receipt_no,
                    "where": f"Table {os_[0].table.number}" if os_ and os_[0].table else (f"Pickup, {os_[0].customer_name}" if os_ else ""),
                    "lines": [{"id": l.id, "name": l.name, "quantity": l.quantity, "options": l.options or [],
                               "amount": round(l.unit_price * l.quantity, 2), "voided": bool(l.voided), "paid": o.paid}
                              for o in os_ for l in o.lines] if p.amount > 0 else []})
    return out
