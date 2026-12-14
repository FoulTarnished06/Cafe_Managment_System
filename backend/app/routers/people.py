"""People and pay: what each person can do for themselves, and what the admin approves and pays.

Staff clock in and out, see their hours and pay, ask for time off, offer shifts to colleagues, set when they can
work, and change their own details. The admin approves timesheets, leave and swaps, sees payroll for any period,
exports it, and invites new people with a link instead of making up a password for them.
"""
import csv
import io
import re
import secrets
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Cafe, LeaveRequest, Shift, SwapRequest, TimeEntry, User
from ..security import admin_only, any_staff, hash_password, verify_password
from .auth import session_payload

router = APIRouter(tags=["people"])
TIME = r"^([01]\d|2[0-3]):[0-5]\d$"


def hours_of(e: TimeEntry, now: datetime | None = None) -> float:
    end = e.clock_out or now or e.clock_in
    return max(0.0, (end - e.clock_in).total_seconds() / 3600)


def entry_out(e: TimeEntry) -> dict:
    wage = e.user.hourly_wage if e.user else 0
    h = hours_of(e)
    return {"id": e.id, "user_id": e.user_id, "name": e.user.name if e.user else "",
            "clock_in": e.clock_in.isoformat(), "clock_out": e.clock_out.isoformat() if e.clock_out else None,
            "hours": round(h, 2), "pay": round(h * wage, 2), "approved": e.approved, "note": e.note}


def leave_out(r: LeaveRequest) -> dict:
    return {"id": r.id, "user_id": r.user_id, "name": r.user.name if r.user else "", "start": r.start.isoformat(),
            "end": r.end.isoformat(), "days": (r.end - r.start).days + 1, "reason": r.reason, "status": r.status}


def swap_out(s: SwapRequest) -> dict:
    return {"id": s.id, "shift_id": s.shift_id, "status": s.status,
            "from_user_id": s.from_user_id, "from_name": s.from_user.name if s.from_user else "",
            "to_user_id": s.to_user_id, "taken_by_id": s.taken_by_id, "taken_by": s.taken_by.name if s.taken_by else None,
            "starts_at": s.shift.starts_at.isoformat(), "ends_at": s.shift.ends_at.isoformat()}


def period(start: date | None, end: date | None, kind: str = "week") -> tuple[date, date]:
    """The period to report: given dates, or this week (Monday first) or this month."""
    today = date.today()
    if start and end:
        return start, end
    if kind == "month":
        first = today.replace(day=1)
        nxt = (first + timedelta(days=32)).replace(day=1)
        return first, nxt - timedelta(days=1)
    monday = today - timedelta(days=today.weekday())
    return monday, monday + timedelta(days=6)


def entries_between(db: Session, cafe_id: int, start: date, end: date, user_id: int | None = None) -> list[TimeEntry]:
    q = select(TimeEntry).where(TimeEntry.cafe_id == cafe_id, TimeEntry.clock_in >= datetime.combine(start, time.min),
                                TimeEntry.clock_in < datetime.combine(end + timedelta(days=1), time.min))
    if user_id:
        q = q.where(TimeEntry.user_id == user_id)
    return db.scalars(q.options(selectinload(TimeEntry.user)).order_by(TimeEntry.clock_in)).all()


# ---------- For everyone on the team ----------

def me_out(u: User, db: Session) -> dict:
    open_entry = db.scalar(select(TimeEntry).where(TimeEntry.user_id == u.id, TimeEntry.clock_out.is_(None)))
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "role": u.role, "job_title": u.job_title,
            "hourly_wage": u.hourly_wage, "availability": u.availability,
            "clocked_in_at": open_entry.clock_in.isoformat() if open_entry else None}


@router.get("/api/staff/me")
def my_details(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    return me_out(user, db)


class MeIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(default="", max_length=40)


@router.put("/api/staff/me")
def update_me(data: MeIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    user.name, user.phone = data.name.strip(), data.phone.strip()
    db.commit()
    return me_out(user, db)


class PasswordIn(BaseModel):
    current: str
    new: str = Field(min_length=8, max_length=128)


@router.post("/api/staff/me/password")
def change_password(data: PasswordIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    if not verify_password(data.current, user.password_hash):
        raise HTTPException(422, "Your current password isn't right.")
    user.password_hash = hash_password(data.new)
    db.commit()
    return {"ok": True}


class DayIn(BaseModel):
    off: bool = False
    from_: str = Field(default="", alias="from")
    to: str = ""


@router.put("/api/staff/me/availability")
def set_availability(days: list[DayIn], user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    if len(days) != 7:
        raise HTTPException(422, "Send all seven days, Monday first.")
    for d in days:
        if not d.off and (not re.match(TIME, d.from_) or not re.match(TIME, d.to)):
            raise HTTPException(422, "Give a from and to time for each day you can work, or mark it off.")
    user.availability = [{"off": d.off, "from": d.from_, "to": d.to} for d in days]
    db.commit()
    return me_out(user, db)


class ClockIn(BaseModel):
    action: str = Field(pattern="^(in|out)$")


@router.post("/api/staff/clock")
def clock(data: ClockIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    now = datetime.now().replace(microsecond=0)
    open_entry = db.scalar(select(TimeEntry).where(TimeEntry.user_id == user.id, TimeEntry.clock_out.is_(None)))
    if data.action == "in":
        if open_entry:
            raise HTTPException(409, "You're already clocked in.")
        db.add(TimeEntry(cafe_id=user.cafe_id, user_id=user.id, clock_in=now))
    else:
        if not open_entry:
            raise HTTPException(409, "You aren't clocked in.")
        open_entry.clock_out = now
    db.commit()
    return me_out(user, db)


@router.get("/api/staff/pay")
def my_pay(kind: str = "week", start: date | None = None, end: date | None = None,
           user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    """Hours and pay for this week, this month, or given dates, from clocked time."""
    a, b = period(start, end, kind)
    rows = entries_between(db, user.cafe_id, a, b, user.id)
    done = [e for e in rows if e.clock_out]
    approved = sum(hours_of(e) for e in done if e.approved)
    waiting = sum(hours_of(e) for e in done if not e.approved)
    planned = db.scalars(select(Shift).where(Shift.user_id == user.id, Shift.starts_at >= datetime.now(),
                                             Shift.starts_at < datetime.combine(b + timedelta(days=1), time.min))).all()
    planned_h = sum((s.ends_at - s.starts_at).total_seconds() / 3600 for s in planned)
    w = user.hourly_wage
    return {"start": a.isoformat(), "end": b.isoformat(), "hourly_wage": w,
            "approved_hours": round(approved, 2), "waiting_hours": round(waiting, 2), "planned_hours": round(planned_h, 2),
            "approved_pay": round(approved * w, 2), "waiting_pay": round(waiting * w, 2),
            "expected_pay": round((approved + waiting + planned_h) * w, 2),
            "entries": [entry_out(e) for e in reversed(rows)]}


@router.get("/api/staff/team")
def team(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(User).where(User.cafe_id == user.cafe_id, User.active.is_(True)).order_by(User.name))
    return [{"id": u.id, "name": u.name, "job_title": u.job_title} for u in rows if u.id != user.id]


class LeaveIn(BaseModel):
    start: date
    end: date
    reason: str = Field(default="", max_length=240)


@router.get("/api/staff/leave")
def my_leave(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(LeaveRequest).where(LeaveRequest.user_id == user.id)
                      .options(selectinload(LeaveRequest.user)).order_by(LeaveRequest.start.desc()))
    return [leave_out(r) for r in rows]


@router.post("/api/staff/leave")
def ask_leave(data: LeaveIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    if data.end < data.start:
        raise HTTPException(422, "The last day can't be before the first.")
    if data.start < date.today():
        raise HTTPException(422, "Ask for time off from today onwards.")
    r = LeaveRequest(cafe_id=user.cafe_id, user_id=user.id, start=data.start, end=data.end, reason=data.reason.strip())
    db.add(r)
    db.commit()
    db.refresh(r)
    return leave_out(r)


@router.delete("/api/staff/leave/{leave_id}")
def cancel_leave(leave_id: int, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    r = db.get(LeaveRequest, leave_id)
    if not r or r.user_id != user.id or r.status != "pending":
        raise HTTPException(404, "There's no waiting request of yours with that number.")
    db.delete(r)
    db.commit()
    return {"ok": True}


def _swaps(db: Session, cafe_id: int, *where):
    return db.scalars(select(SwapRequest).where(SwapRequest.cafe_id == cafe_id, *where)
                      .options(selectinload(SwapRequest.shift), selectinload(SwapRequest.from_user),
                               selectinload(SwapRequest.taken_by)).order_by(SwapRequest.created_at.desc())).all()


@router.get("/api/staff/swaps")
def swaps(user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    """Shifts colleagues are offering that this person can take, and this person's own offers."""
    offered = _swaps(db, user.cafe_id, SwapRequest.status == "open", SwapRequest.from_user_id != user.id,
                     or_(SwapRequest.to_user_id.is_(None), SwapRequest.to_user_id == user.id))
    mine = _swaps(db, user.cafe_id, or_(SwapRequest.from_user_id == user.id, SwapRequest.taken_by_id == user.id))
    return {"offered": [swap_out(s) for s in offered if s.shift.starts_at > datetime.now()],
            "mine": [swap_out(s) for s in mine]}


class OfferIn(BaseModel):
    to_user_id: int | None = None


@router.post("/api/staff/shifts/{shift_id}/offer")
def offer_shift(shift_id: int, data: OfferIn, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    s = db.get(Shift, shift_id)
    if not s or s.user_id != user.id or s.starts_at <= datetime.now():
        raise HTTPException(404, "You can only offer your own shifts that haven't started.")
    if db.scalar(select(SwapRequest.id).where(SwapRequest.shift_id == s.id, SwapRequest.status.in_(("open", "taken")))):
        raise HTTPException(409, "This shift is already on offer.")
    r = SwapRequest(cafe_id=user.cafe_id, shift_id=s.id, from_user_id=user.id, to_user_id=data.to_user_id)
    db.add(r)
    db.commit()
    return swap_out(_swaps(db, user.cafe_id, SwapRequest.id == r.id)[0])


@router.post("/api/staff/swaps/{swap_id}/take")
def take_shift(swap_id: int, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    r = db.get(SwapRequest, swap_id)
    if not r or r.cafe_id != user.cafe_id or r.status != "open" or r.from_user_id == user.id \
            or (r.to_user_id and r.to_user_id != user.id):
        raise HTTPException(404, "That shift isn't on offer to you.")
    r.status, r.taken_by_id = "taken", user.id
    db.commit()
    return swap_out(_swaps(db, user.cafe_id, SwapRequest.id == r.id)[0])


@router.delete("/api/staff/swaps/{swap_id}")
def cancel_offer(swap_id: int, user: User = Depends(any_staff), db: Session = Depends(get_db)) -> dict:
    r = db.get(SwapRequest, swap_id)
    if not r or r.from_user_id != user.id or r.status not in ("open", "taken"):
        raise HTTPException(404, "There's no offer of yours with that number.")
    r.status = "cancelled"
    db.commit()
    return {"ok": True}


# ---------- For the admin ----------

@router.get("/api/admin/payroll")
def payroll(kind: str = "week", start: date | None = None, end: date | None = None,
            user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    a, b = period(start, end, kind)
    rows = entries_between(db, user.cafe_id, a, b)
    people = db.scalars(select(User).where(User.cafe_id == user.cafe_id).order_by(User.name)).all()
    out = []
    for p in people:
        mine = [e for e in rows if e.user_id == p.id and e.clock_out]
        approved = sum(hours_of(e) for e in mine if e.approved)
        waiting = sum(hours_of(e) for e in mine if not e.approved)
        if not mine and not p.active:
            continue
        out.append({"user_id": p.id, "name": p.name, "job_title": p.job_title, "hourly_wage": p.hourly_wage,
                    "approved_hours": round(approved, 2), "waiting_hours": round(waiting, 2),
                    "pay": round(approved * p.hourly_wage, 2), "waiting_pay": round(waiting * p.hourly_wage, 2)})
    return {"start": a.isoformat(), "end": b.isoformat(), "people": out,
            "total_pay": round(sum(r["pay"] for r in out), 2), "total_waiting": round(sum(r["waiting_pay"] for r in out), 2)}


@router.get("/api/admin/payroll.csv")
def payroll_csv(kind: str = "week", start: date | None = None, end: date | None = None,
                user: User = Depends(admin_only), db: Session = Depends(get_db)) -> StreamingResponse:
    data = payroll(kind, start, end, user, db)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Name", "Job", "Pay per hour", "Approved hours", "Pay", "Hours waiting for approval"])
    for r in data["people"]:
        w.writerow([r["name"], r["job_title"], r["hourly_wage"], r["approved_hours"], r["pay"], r["waiting_hours"]])
    w.writerow(["Total", "", "", "", data["total_pay"], ""])
    name = f"payroll-{data['start']}-to-{data['end']}.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/api/admin/approvals")
def approvals(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    times = db.scalars(select(TimeEntry).where(TimeEntry.cafe_id == user.cafe_id, TimeEntry.approved.is_(False),
                                               TimeEntry.clock_out.is_not(None))
                       .options(selectinload(TimeEntry.user)).order_by(TimeEntry.clock_in)).all()
    leave = db.scalars(select(LeaveRequest).where(LeaveRequest.cafe_id == user.cafe_id, LeaveRequest.status == "pending")
                       .options(selectinload(LeaveRequest.user)).order_by(LeaveRequest.start)).all()
    swaps_ = _swaps(db, user.cafe_id, SwapRequest.status == "taken")
    return {"time": [entry_out(e) for e in times], "leave": [leave_out(r) for r in leave],
            "swaps": [swap_out(s) for s in swaps_]}


class TimeFix(BaseModel):
    approved: bool = True
    clock_in: datetime | None = None
    clock_out: datetime | None = None


@router.post("/api/admin/time/{entry_id:int}")
def approve_time(entry_id: int, data: TimeFix, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    e = db.get(TimeEntry, entry_id)
    if not e or e.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    if data.clock_in:
        e.clock_in = data.clock_in.replace(tzinfo=None)
    if data.clock_out:
        e.clock_out = data.clock_out.replace(tzinfo=None)
    if e.clock_out and e.clock_out <= e.clock_in:
        raise HTTPException(422, "Clocking out has to come after clocking in.")
    e.approved = data.approved
    db.commit()
    db.refresh(e)
    return entry_out(e)


@router.post("/api/admin/time/approve-all")
def approve_all(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(TimeEntry).where(TimeEntry.cafe_id == user.cafe_id, TimeEntry.approved.is_(False),
                                              TimeEntry.clock_out.is_not(None))).all()
    for e in rows:
        e.approved = True
    db.commit()
    return {"approved": len(rows)}


class Decision(BaseModel):
    approve: bool


@router.post("/api/admin/leave/{leave_id}")
def decide_leave(leave_id: int, data: Decision, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    r = db.get(LeaveRequest, leave_id)
    if not r or r.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    r.status = "approved" if data.approve else "declined"
    if data.approve:  # their shifts in that time come off the rota, with any offers of them
        for s in db.scalars(select(Shift).where(Shift.user_id == r.user_id,
                                                Shift.starts_at >= datetime.combine(r.start, time.min),
                                                Shift.starts_at < datetime.combine(r.end + timedelta(days=1), time.min))).all():
            for o in db.scalars(select(SwapRequest).where(SwapRequest.shift_id == s.id)).all():
                db.delete(o)
            db.delete(s)
    db.commit()
    return leave_out(r)


@router.post("/api/admin/swaps/{swap_id}")
def decide_swap(swap_id: int, data: Decision, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    r = db.get(SwapRequest, swap_id)
    if not r or r.cafe_id != user.cafe_id or r.status != "taken":
        raise HTTPException(404, "There's no taken shift waiting with that number.")
    r.status = "approved" if data.approve else "declined"
    if data.approve:
        r.shift.user_id = r.taken_by_id
    db.commit()
    return swap_out(_swaps(db, user.cafe_id, SwapRequest.id == r.id)[0])


@router.post("/api/admin/staff/{user_id}/invite")
def invite(user_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    """A one-time link the new person opens to set their own password."""
    u = db.get(User, user_id)
    if not u or u.cafe_id != user.cafe_id:
        raise HTTPException(404, "Not found.")
    u.invite_token = secrets.token_urlsafe(24)
    db.commit()
    return {"path": f"/invite/{u.invite_token}"}


# ---------- Opening an invite link ----------

@router.get("/api/auth/invite/{token}")
def read_invite(token: str, db: Session = Depends(get_db)) -> dict:
    u = db.scalar(select(User).where(User.invite_token == token))
    if not u:
        raise HTTPException(404, "This invite link has been used or replaced. Ask your manager for a new one.")
    return {"name": u.name, "email": u.email, "cafe": db.get(Cafe, u.cafe_id).name}


class AcceptIn(BaseModel):
    password: str = Field(min_length=8, max_length=128)


@router.post("/api/auth/invite/{token}")
def accept_invite(token: str, data: AcceptIn, db: Session = Depends(get_db)) -> dict:
    u = db.scalar(select(User).where(User.invite_token == token))
    if not u:
        raise HTTPException(404, "This invite link has been used or replaced. Ask your manager for a new one.")
    u.password_hash, u.invite_token, u.active = hash_password(data.password), None, True
    db.commit()
    return session_payload(u, db.get(Cafe, u.cafe_id))
