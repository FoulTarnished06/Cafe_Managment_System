"""Everything a cafe's admin edits: the cafe page, menu and recipes, stock, tables, staff and shifts."""
import re
import secrets
import uuid
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..config import UPLOAD_DIR
from ..db import get_db
from ..library import ALLERGENS, LAYOUTS, SECTIONS, TEMPLATES, photo
from ..models import (DEFAULT_SECTIONS, PAGE_FIELDS, Cafe, CafeTable, Ingredient, MenuItem, RecipeLine, Reservation,
                      Shift, User)
from ..security import admin_only, hash_password
from ..serialize import (THEMES, cafe_public, ingredient_out, item_admin, reservation_out, shift_out, table_out,
                         user_out)
from .public import page_payload

router = APIRouter(prefix="/api/admin", tags=["admin"])
TIME = r"^([01]\d|2[0-3]):[0-5]\d$"


def own(db: Session, model, obj_id: int, user: User):
    obj = db.get(model, obj_id)
    if not obj or getattr(obj, "cafe_id", None) != user.cafe_id:
        raise HTTPException(404, "Not found.")
    return obj


# ---------- Cafe page and settings ----------

class DayHours(BaseModel):
    open: str = ""
    close: str = ""
    closed: bool = False


class DetailsIn(BaseModel):
    """Facts that take effect at once: they decide bookings and what staff see."""
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="", max_length=240)
    email: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    currency: str = Field(default="₹", max_length=8)
    hours: list[DayHours] = Field(min_length=7, max_length=7)
    booking_minutes: int = Field(default=90, ge=30, le=300)
    gst_rate: float = Field(default=5.0, ge=0, le=28)
    gst_included: bool = True
    gstin: str = Field(default="", max_length=20)
    takeaway: bool = True
    booking_deposit: float = Field(default=100, ge=0, le=5000)  # a head, paid by guests who book without an account
    loyalty_stamps: int = Field(default=0, ge=0, le=20)
    loyalty_reward: str = Field(default="", max_length=120)


class PageIn(BaseModel):
    """How the customer page looks and what it says. Saved as a draft until published."""
    tagline: str = Field(default="", max_length=240)
    about: str = Field(default="", max_length=2000)
    story_title: str = Field(default="", max_length=120)
    story_text: str = Field(default="", max_length=4000)
    hero_photos: list[str] = Field(default_factory=list, max_length=3)
    story_photos: list[str] = Field(default_factory=list, max_length=8)
    photo_credits: str = Field(default="", max_length=1000)
    theme: str
    layout: str = "photo-first"
    sections: list[str] = Field(default_factory=lambda: list(DEFAULT_SECTIONS), max_length=4)


def admin_cafe(cafe: Cafe) -> dict:
    """The live settings, the draft page laid over them, and whether there is anything to publish."""
    return {**cafe_public(cafe, draft=True), "has_draft": bool(cafe.draft), "setup_done": cafe.setup_done,
            "live_theme": cafe.theme}


@router.get("/cafe")
def get_cafe(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    return admin_cafe(db.get(Cafe, user.cafe_id))


@router.put("/cafe")
def update_details(data: DetailsIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    for i, d in enumerate(data.hours):
        if not d.closed and (not re.match(TIME, d.open) or not re.match(TIME, d.close)):
            raise HTTPException(422, f"Set both opening and closing times for day {i + 1}, or mark it closed.")
    cafe = db.get(Cafe, user.cafe_id)
    for key, value in data.model_dump().items():
        setattr(cafe, key, value)
    db.commit()
    return admin_cafe(cafe)


@router.put("/cafe/page")
def save_page_draft(data: PageIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    if data.theme not in THEMES:
        raise HTTPException(422, "Pick one of the listed styles.")
    if data.layout not in LAYOUTS:
        raise HTTPException(422, "Pick one of the listed layouts.")
    if not data.sections or any(s not in SECTIONS for s in data.sections) or len(set(data.sections)) != len(data.sections):
        raise HTTPException(422, "Show at least one section, and each one once.")
    cafe = db.get(Cafe, user.cafe_id)
    new = data.model_dump()
    live = {k: getattr(cafe, k) for k in PAGE_FIELDS}
    cafe.draft = None if new == live else new
    db.commit()
    return admin_cafe(cafe)


@router.post("/cafe/publish")
def publish_page(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    for key, value in (cafe.draft or {}).items():
        if key in PAGE_FIELDS:
            setattr(cafe, key, value)
    cafe.draft = None
    db.commit()
    return admin_cafe(cafe)


@router.post("/cafe/discard")
def discard_draft(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    cafe.draft = None
    db.commit()
    return admin_cafe(cafe)


@router.get("/cafe/preview")
def preview_page(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    """The customer page as it will look once the draft is published."""
    return page_payload(db, db.get(Cafe, user.cafe_id), draft=True)


@router.post("/setup/done")
def finish_setup(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    cafe = db.get(Cafe, user.cafe_id)
    cafe.setup_done = True
    db.commit()
    return admin_cafe(cafe)


@router.post("/uploads")
async def upload_photo(file: UploadFile = File(...), user: User = Depends(admin_only)) -> dict:
    ext = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        raise HTTPException(422, "Upload a JPG, PNG or WebP photo.")
    data = await file.read()
    if len(data) > 6 * 1024 * 1024:
        raise HTTPException(413, "That photo is over 6 MB. Upload a smaller one.")
    folder = UPLOAD_DIR / str(user.cafe_id)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}.{ext}"
    (folder / name).write_bytes(data)
    return {"url": f"/uploads/{user.cafe_id}/{name}"}


# ---------- Menu and recipes ----------

class RecipeIn(BaseModel):
    ingredient_id: int
    quantity: float = Field(gt=0)


class Choice(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    price: float = Field(default=0, ge=0)


class OptionGroup(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    required: bool = False
    choices: list[Choice] = Field(min_length=1, max_length=12)


class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=240)
    category: str = Field(default="", max_length=60)
    price: float = Field(ge=0)
    photo: str = ""
    available: bool = True
    batch_baked: bool = False
    diet: str = Field(default="", pattern="^(veg|egg|non-veg|)$")
    options: list[OptionGroup] = Field(default_factory=list, max_length=6)
    allergens: list[str] = Field(default_factory=list, max_length=len(ALLERGENS))
    sort: int = 0
    recipe: list[RecipeIn] = Field(default_factory=list)


def _items(db: Session, cafe_id: int):
    return db.scalars(select(MenuItem).where(MenuItem.cafe_id == cafe_id)
                      .options(selectinload(MenuItem.recipe).selectinload(RecipeLine.ingredient))
                      .order_by(MenuItem.sort, MenuItem.id)).all()


def _apply_item(db: Session, item: MenuItem, data: ItemIn, cafe_id: int) -> None:
    if any(a not in ALLERGENS for a in data.allergens):
        raise HTTPException(422, "Pick allergens from the listed ones.")
    for key in ("name", "description", "category", "price", "photo", "available", "batch_baked", "diet", "sort"):
        setattr(item, key, getattr(data, key))
    item.allergens = [a for a in ALLERGENS if a in data.allergens]
    item.options = [g.model_dump() for g in data.options]
    item.recipe.clear()
    db.flush()
    for r in data.recipe:
        ing = db.get(Ingredient, r.ingredient_id)
        if not ing or ing.cafe_id != cafe_id:
            raise HTTPException(422, "A recipe uses an ingredient that isn't in your stock list.")
        item.recipe.append(RecipeLine(ingredient_id=ing.id, quantity=r.quantity, ingredient=ing))


@router.get("/menu")
def list_menu(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    return [item_admin(i) for i in _items(db, user.cafe_id)]


@router.post("/menu")
def create_item(data: ItemIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    item = MenuItem(cafe_id=user.cafe_id, name=data.name, price=data.price)
    db.add(item)
    _apply_item(db, item, data, user.cafe_id)
    db.commit()
    return item_admin(item)


@router.put("/menu/{item_id}")
def update_item(item_id: int, data: ItemIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    item = own(db, MenuItem, item_id, user)
    _apply_item(db, item, data, user.cafe_id)
    db.commit()
    return item_admin(item)


@router.delete("/menu/{item_id}")
def delete_item(item_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    db.delete(own(db, MenuItem, item_id, user))
    db.commit()
    return {"ok": True}


@router.get("/menu/templates")
def menu_templates(user: User = Depends(admin_only)) -> list[dict]:
    return [{"id": key, "name": name, "items": [i[0] for i in items]} for key, (name, items) in TEMPLATES.items()]


class TemplateIn(BaseModel):
    template: str


@router.post("/menu/templates")
def add_template(data: TemplateIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    """Adds a starter menu the cafe then edits. Items already on the menu by name are skipped."""
    if data.template not in TEMPLATES:
        raise HTTPException(422, "Pick one of the listed starter menus.")
    have = {i.name.lower() for i in _items(db, user.cafe_id)}
    sort = len(have)
    for name, cat, price, desc, diet, allergens, pid in TEMPLATES[data.template][1]:
        if name.lower() in have:
            continue
        db.add(MenuItem(cafe_id=user.cafe_id, name=name, category=cat, price=price, description=desc, diet=diet,
                        allergens=list(allergens), photo=photo(pid), sort=sort))
        sort += 1
    db.commit()
    return [item_admin(i) for i in _items(db, user.cafe_id)]


# ---------- Stock ----------

class IngredientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    unit: str = Field(pattern="^(g|ml|pcs)$")
    stock: float = Field(ge=0)
    reorder_level: float = Field(ge=0)
    cost_per_unit: float = Field(ge=0)
    shelf_life_days: int = Field(ge=1, le=3650)
    batch_expires: date | None = None
    supplier_id: int | None = None


@router.get("/ingredients")
def list_ingredients(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Ingredient).where(Ingredient.cafe_id == user.cafe_id).order_by(Ingredient.name))
    return [ingredient_out(g) for g in rows]


@router.post("/ingredients")
def create_ingredient(data: IngredientIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    g = Ingredient(cafe_id=user.cafe_id, **data.model_dump())
    if not g.batch_expires:
        g.batch_expires = date.today() + timedelta(days=g.shelf_life_days)
    db.add(g)
    db.commit()
    return ingredient_out(g)


@router.put("/ingredients/{ing_id}")
def update_ingredient(ing_id: int, data: IngredientIn, user: User = Depends(admin_only),
                      db: Session = Depends(get_db)) -> dict:
    g = own(db, Ingredient, ing_id, user)
    for key, value in data.model_dump().items():
        setattr(g, key, value)
    db.commit()
    return ingredient_out(g)


class RestockIn(BaseModel):
    quantity: float = Field(gt=0)


@router.post("/ingredients/{ing_id}/restock")
def restock(ing_id: int, data: RestockIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    g = own(db, Ingredient, ing_id, user)
    g.stock += data.quantity
    g.batch_expires = date.today() + timedelta(days=g.shelf_life_days)
    db.commit()
    return ingredient_out(g)


@router.delete("/ingredients/{ing_id}")
def delete_ingredient(ing_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    db.delete(own(db, Ingredient, ing_id, user))
    db.commit()
    return {"ok": True}


# ---------- Tables ----------

class TableIn(BaseModel):
    number: int = Field(ge=1, le=999)
    seats: int = Field(ge=1, le=40)


@router.get("/tables")
def list_tables(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(CafeTable).where(CafeTable.cafe_id == user.cafe_id).order_by(CafeTable.number))
    return [table_out(t) for t in rows]


@router.post("/tables")
def create_table(data: TableIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    if db.scalar(select(CafeTable.id).where(CafeTable.cafe_id == user.cafe_id, CafeTable.number == data.number)):
        raise HTTPException(409, f"Table {data.number} already exists.")
    t = CafeTable(cafe_id=user.cafe_id, number=data.number, seats=data.seats, token=secrets.token_urlsafe(12))
    db.add(t)
    db.commit()
    return table_out(t)


class TablesIn(BaseModel):
    count: int = Field(ge=1, le=60)
    seats: int = Field(ge=1, le=40)


@router.post("/tables/bulk")
def create_tables(data: TablesIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    """Adds `count` tables, numbered on from the highest table number the cafe has."""
    top = max(db.scalars(select(CafeTable.number).where(CafeTable.cafe_id == user.cafe_id)).all(), default=0)
    for n in range(top + 1, top + 1 + data.count):
        db.add(CafeTable(cafe_id=user.cafe_id, number=n, seats=data.seats, token=secrets.token_urlsafe(12)))
    db.commit()
    rows = db.scalars(select(CafeTable).where(CafeTable.cafe_id == user.cafe_id).order_by(CafeTable.number))
    return [table_out(t) for t in rows]


@router.put("/tables/{table_id}")
def update_table(table_id: int, data: TableIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    t = own(db, CafeTable, table_id, user)
    t.number, t.seats = data.number, data.seats
    db.commit()
    return table_out(t)


@router.delete("/tables/{table_id}")
def delete_table(table_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    db.delete(own(db, CafeTable, table_id, user))
    db.commit()
    return {"ok": True}


# ---------- Staff and shifts ----------

class StaffIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    role: str = Field(pattern="^(admin|kitchen|floor)$")
    job_title: str = Field(default="", max_length=60)
    hourly_wage: float = Field(ge=0)
    active: bool = True
    password: str | None = Field(default=None, min_length=8, max_length=128)


@router.get("/staff")
def list_staff(user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(User).where(User.cafe_id == user.cafe_id).order_by(User.role, User.name))
    return [user_out(u) for u in rows]


@router.post("/staff")
def create_staff(data: StaffIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    if db.scalar(select(User.id).where(User.email == data.email.lower())):
        raise HTTPException(409, "Someone already uses this email.")
    # Without a password, the person gets an invite link and sets their own.
    u = User(cafe_id=user.cafe_id, name=data.name, email=data.email.lower(), role=data.role,
             job_title=data.job_title, hourly_wage=data.hourly_wage, active=data.active,
             password_hash=hash_password(data.password or secrets.token_urlsafe(32)),
             invite_token=None if data.password else secrets.token_urlsafe(24))
    db.add(u)
    db.commit()
    return {**user_out(u), "invite_path": f"/invite/{u.invite_token}" if u.invite_token else None}


@router.put("/staff/{user_id}")
def update_staff(user_id: int, data: StaffIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    u = own(db, User, user_id, user)
    if u.id == user.id and (data.role != "admin" or not data.active):
        raise HTTPException(422, "You can't remove your own admin access.")
    u.name, u.email, u.role, u.job_title = data.name, data.email.lower(), data.role, data.job_title
    u.hourly_wage, u.active = data.hourly_wage, data.active
    if data.password:
        u.password_hash = hash_password(data.password)
    db.commit()
    return user_out(u)


class ShiftIn(BaseModel):
    user_id: int
    starts_at: datetime
    ends_at: datetime


@router.get("/shifts")
def list_shifts(start: date | None = None, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    start = start or date.today()
    begin = datetime.combine(start, datetime.min.time())
    rows = db.scalars(select(Shift).where(Shift.cafe_id == user.cafe_id, Shift.starts_at >= begin,
                                          Shift.starts_at < begin + timedelta(days=7))
                      .options(selectinload(Shift.user)).order_by(Shift.starts_at))
    return [shift_out(s) for s in rows]


@router.post("/shifts")
def create_shift(data: ShiftIn, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    own(db, User, data.user_id, user)
    if data.ends_at <= data.starts_at:
        raise HTTPException(422, "A shift has to end after it starts.")
    s = Shift(cafe_id=user.cafe_id, user_id=data.user_id, starts_at=data.starts_at, ends_at=data.ends_at)
    db.add(s)
    db.commit()
    db.refresh(s)
    return shift_out(s)


@router.delete("/shifts/{shift_id}")
def delete_shift(shift_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> dict:
    db.delete(own(db, Shift, shift_id, user))
    db.commit()
    return {"ok": True}


# ---------- Reservations ----------

@router.get("/reservations")
def list_reservations(day: date | None = None, user: User = Depends(admin_only), db: Session = Depends(get_db)) -> list[dict]:
    begin = datetime.combine(day or date.today(), datetime.min.time())
    rows = db.scalars(select(Reservation).where(Reservation.cafe_id == user.cafe_id, Reservation.starts_at >= begin,
                                                Reservation.starts_at < begin + timedelta(days=7))
                      .options(selectinload(Reservation.table)).order_by(Reservation.starts_at))
    return [reservation_out(r) for r in rows]
