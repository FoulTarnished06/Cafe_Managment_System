"""Database tables. Every row that belongs to a cafe carries its cafe_id, so cafes never see each other's data."""
from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

# Opening hours: one entry per weekday, Monday first.
DEFAULT_HOURS = [{"open": "", "close": "", "closed": True} for _ in range(7)]
# Sections of a cafe's page below the top, in the order they show.
DEFAULT_SECTIONS = ["order", "menu", "story", "visit"]
# What the customer page shows; edits to these wait in Cafe.draft until the admin publishes them.
PAGE_FIELDS = ("tagline", "about", "story_title", "story_text", "hero_photos", "story_photos", "photo_credits",
               "theme", "layout", "sections")


class Cafe(Base):
    __tablename__ = "cafes"
    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    tagline: Mapped[str] = mapped_column(String(240), default="")
    about: Mapped[str] = mapped_column(Text, default="")
    story_title: Mapped[str] = mapped_column(String(120), default="")
    story_text: Mapped[str] = mapped_column(Text, default="")
    address: Mapped[str] = mapped_column(String(240), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    currency: Mapped[str] = mapped_column(String(8), default="₹")
    hours: Mapped[list] = mapped_column(JSON, default=lambda: [dict(d) for d in DEFAULT_HOURS])
    theme: Mapped[str] = mapped_column(String(40), default="editorial-motion")
    hero_photos: Mapped[list] = mapped_column(JSON, default=list)
    story_photos: Mapped[list] = mapped_column(JSON, default=list)
    photo_credits: Mapped[str] = mapped_column(Text, default="")  # credits for the cafe's own uploads
    layout: Mapped[str] = mapped_column(String(30), default="photo-first")
    sections: Mapped[list] = mapped_column(JSON, default=lambda: list(DEFAULT_SECTIONS))  # shown, in order
    # Page changes the admin has saved but not published yet: the same keys as PAGE_FIELDS.
    draft: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    setup_done: Mapped[bool] = mapped_column(Boolean, default=False)
    # GST: the rate, whether menu prices already include it, and the cafe's GST number for receipts.
    gst_rate: Mapped[float] = mapped_column(Float, default=5.0)
    gst_included: Mapped[bool] = mapped_column(Boolean, default=True)
    gstin: Mapped[str] = mapped_column(String(20), default="")
    takeaway: Mapped[bool] = mapped_column(Boolean, default=True)  # guests can order for pickup from the page
    loyalty_stamps: Mapped[int] = mapped_column(Integer, default=0)  # stamps for a reward; 0 means no loyalty card
    loyalty_reward: Mapped[str] = mapped_column(String(120), default="")
    booking_minutes: Mapped[int] = mapped_column(Integer, default=90)
    # Guests booking without an account pay this much a head when they book; it comes off their bill. 0 turns it off.
    booking_deposit: Mapped[float] = mapped_column(Float, default=100)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20))  # admin, kitchen or floor
    job_title: Mapped[str] = mapped_column(String(60), default="")
    hourly_wage: Mapped[float] = mapped_column(Float, default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    phone: Mapped[str] = mapped_column(String(40), default="")
    # When each person can work: seven entries, Monday first, {"from": "HH:MM", "to": "HH:MM", "off": bool}.
    availability: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # A one-time code in the link the admin shares, so a new person sets their own password.
    invite_token: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)


class Shift(Base):
    __tablename__ = "shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime)
    ends_at: Mapped[datetime] = mapped_column(DateTime)
    user: Mapped[User] = relationship()


class TimeEntry(Base):
    """One stretch of work: clocked in, then clocked out. Pay is worked out from these, once the admin approves them."""
    __tablename__ = "time_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    clock_in: Mapped[datetime] = mapped_column(DateTime, index=True)
    clock_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    approved: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str] = mapped_column(String(240), default="")
    user: Mapped[User] = relationship()


class LeaveRequest(Base):
    __tablename__ = "leave_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    start: Mapped[date] = mapped_column(Date)
    end: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(String(240), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, approved, declined
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    user: Mapped[User] = relationship()


class SwapRequest(Base):
    """A shift offered to colleagues. Someone takes it, then the admin approves the change."""
    __tablename__ = "swap_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    shift_id: Mapped[int] = mapped_column(ForeignKey("shifts.id", ondelete="CASCADE"), index=True)
    from_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    to_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    taken_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="open")  # open, taken, approved, declined, cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    shift: Mapped[Shift] = relationship()
    from_user: Mapped[User] = relationship(foreign_keys=[from_user_id])
    taken_by: Mapped[User | None] = relationship(foreign_keys=[taken_by_id])


class MenuItem(Base):
    __tablename__ = "menu_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(240), default="")
    category: Mapped[str] = mapped_column(String(60), default="")
    price: Mapped[float] = mapped_column(Float)
    photo: Mapped[str] = mapped_column(String(300), default="")
    available: Mapped[bool] = mapped_column(Boolean, default=True)
    batch_baked: Mapped[bool] = mapped_column(Boolean, default=False)  # made ahead in batches, so prep can be planned
    diet: Mapped[str] = mapped_column(String(10), default="")  # veg, egg, non-veg, or not said
    # Choices guests make: [{"name": "Size", "required": true, "choices": [{"name": "Large", "price": 40}]}]
    options: Mapped[list] = mapped_column(JSON, default=list)
    allergens: Mapped[list] = mapped_column(JSON, default=list)
    sort: Mapped[int] = mapped_column(Integer, default=0)
    recipe: Mapped[list["RecipeLine"]] = relationship(cascade="all, delete-orphan", back_populates="item")


class Ingredient(Base):
    __tablename__ = "ingredients"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    unit: Mapped[str] = mapped_column(String(20))  # g, ml or pcs
    stock: Mapped[float] = mapped_column(Float, default=0)
    reorder_level: Mapped[float] = mapped_column(Float, default=0)
    cost_per_unit: Mapped[float] = mapped_column(Float, default=0)
    shelf_life_days: Mapped[int] = mapped_column(Integer, default=30)
    batch_expires: Mapped[date | None] = mapped_column(Date, nullable=True)
    supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True)


class RecipeLine(Base):
    __tablename__ = "recipe_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("menu_items.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[int] = mapped_column(ForeignKey("ingredients.id", ondelete="CASCADE"))
    quantity: Mapped[float] = mapped_column(Float)
    item: Mapped[MenuItem] = relationship(back_populates="recipe")
    ingredient: Mapped[Ingredient] = relationship()


class CafeTable(Base):
    __tablename__ = "cafe_tables"
    __table_args__ = (UniqueConstraint("cafe_id", "number"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    seats: Mapped[int] = mapped_column(Integer, default=2)
    token: Mapped[str] = mapped_column(String(40), unique=True, index=True)


class Reservation(Base):
    __tablename__ = "reservations"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    table_id: Mapped[int | None] = mapped_column(ForeignKey("cafe_tables.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(40), default="")
    guests: Mapped[int] = mapped_column(Integer)
    starts_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    status: Mapped[str] = mapped_column(String(20), default="booked")  # booked, seated, cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    token: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)  # the guest's link to confirm or cancel
    confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    deposit: Mapped[float] = mapped_column(Float, default=0)  # paid ahead by a guest without an account
    deposit_left: Mapped[float] = mapped_column(Float, default=0)  # what hasn't yet come off their bill
    deposit_refunded: Mapped[float] = mapped_column(Float, default=0)
    deposit_payment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    table: Mapped[CafeTable | None] = relationship()


class Customer(Base):
    """A guest's own account at one cafe: they book and order without paying ahead, and see their bookings and orders."""
    __tablename__ = "customers"
    __table_args__ = (UniqueConstraint("cafe_id", "email"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), index=True)
    phone: Mapped[str] = mapped_column(String(40), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


class WaitlistEntry(Base):
    """A guest waiting for a table at a time that was full. A cancellation books the first who fits."""
    __tablename__ = "waitlist"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(40), default="")
    guests: Mapped[int] = mapped_column(Integer)
    wanted_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    status: Mapped[str] = mapped_column(String(20), default="waiting")  # waiting, booked, removed
    token: Mapped[str] = mapped_column(String(40), index=True)
    reservation_id: Mapped[int | None] = mapped_column(ForeignKey("reservations.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


class LoyaltyCard(Base):
    """Stamps a guest collects by phone number, one per paid bill."""
    __tablename__ = "loyalty_cards"
    __table_args__ = (UniqueConstraint("cafe_id", "phone"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    phone: Mapped[str] = mapped_column(String(20))
    stamps: Mapped[int] = mapped_column(Integer, default=0)
    rewards_used: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


class Feedback(Base):
    """What a guest said after paying. Only the cafe's admin sees it; it is never shown on the page."""
    __tablename__ = "feedback"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id", ondelete="SET NULL"), nullable=True, unique=True)
    table: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rating: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(String(1000), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)


class Order(Base):
    __tablename__ = "orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    table_id: Mapped[int | None] = mapped_column(ForeignKey("cafe_tables.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="new")  # new, preparing, ready, served
    total: Mapped[float] = mapped_column(Float, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0)
    paid: Mapped[bool] = mapped_column(Boolean, default=False)
    payment_method: Mapped[str] = mapped_column(String(20), default="")
    note: Mapped[str] = mapped_column(String(240), default="")
    kind: Mapped[str] = mapped_column(String(20), default="table")  # table or takeaway
    customer_name: Mapped[str] = mapped_column(String(120), default="")
    customer_phone: Mapped[str] = mapped_column(String(40), default="")
    pickup_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    token: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)  # a takeaway guest's tracking link
    discount: Mapped[float] = mapped_column(Float, default=0)
    discount_note: Mapped[str] = mapped_column(String(120), default="")
    tax: Mapped[float] = mapped_column(Float, default=0)
    amount_paid: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ready_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # when the kitchen marked it ready
    lines: Mapped[list["OrderLine"]] = relationship(cascade="all, delete-orphan", back_populates="order")
    table: Mapped[CafeTable | None] = relationship()


class OrderLine(Base):
    __tablename__ = "order_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    item_id: Mapped[int | None] = mapped_column(ForeignKey("menu_items.id", ondelete="SET NULL"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[float] = mapped_column(Float)
    unit_cost: Mapped[float] = mapped_column(Float, default=0)
    options: Mapped[list] = mapped_column(JSON, default=list)  # the choices made, such as ["Large", "Oat milk"]
    voided: Mapped[bool] = mapped_column(Boolean, default=False)  # taken off the bill before paying, or refunded
    void_reason: Mapped[str] = mapped_column(String(120), default="")
    order: Mapped[Order] = relationship(back_populates="lines")


class Payment(Base):
    """Money in, or a refund out (a negative amount). A bill split between people gets one payment each."""
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    table_id: Mapped[int | None] = mapped_column(ForeignKey("cafe_tables.id", ondelete="SET NULL"), nullable=True)
    order_ids: Mapped[list] = mapped_column(JSON, default=list)
    amount: Mapped[float] = mapped_column(Float)
    tax: Mapped[float] = mapped_column(Float, default=0)
    method: Mapped[str] = mapped_column(String(20))
    note: Mapped[str] = mapped_column(String(160), default="")
    receipt_no: Mapped[str] = mapped_column(String(30), index=True)
    receipt_token: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
    stamped: Mapped[bool] = mapped_column(Boolean, default=False)  # a loyalty stamp was collected for it


class WasteLog(Base):
    __tablename__ = "waste_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[int | None] = mapped_column(ForeignKey("ingredients.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(120))
    quantity: Mapped[float] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(20))
    cost: Mapped[float] = mapped_column(Float)
    reason: Mapped[str] = mapped_column(String(60), default="expired")
    day: Mapped[date] = mapped_column(Date, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(40), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    notes: Mapped[str] = mapped_column(String(240), default="")


class PurchaseOrder(Base):
    """An order to a supplier. Receiving it adds its quantities to stock."""
    __tablename__ = "purchase_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft, sent, received, cancelled
    lines: Mapped[list] = mapped_column(JSON, default=list)  # [{"ingredient_id", "name", "unit", "quantity", "cost"}]
    total: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    received_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    supplier: Mapped[Supplier | None] = relationship()


class StockCount(Base):
    """A counted quantity compared with what the system expected. The count replaces the stock figure."""
    __tablename__ = "stock_counts"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[int] = mapped_column(ForeignKey("ingredients.id", ondelete="CASCADE"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    expected: Mapped[float] = mapped_column(Float)
    counted: Mapped[float] = mapped_column(Float)
    value: Mapped[float] = mapped_column(Float, default=0)  # the difference in money; negative means missing stock
    counted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
    ingredient: Mapped[Ingredient] = relationship()
    user: Mapped[User | None] = relationship()


class Expense(Base):
    """Money out that isn't stock: rent, power, repairs and the like. Counted in profit."""
    __tablename__ = "expenses"
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    category: Mapped[str] = mapped_column(String(30))
    amount: Mapped[float] = mapped_column(Float)
    note: Mapped[str] = mapped_column(String(240), default="")


class CloseOut(Base):
    """The end of a day: what should be in the till by method, what was counted, and the difference."""
    __tablename__ = "close_outs"
    __table_args__ = (UniqueConstraint("cafe_id", "day"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    cafe_id: Mapped[int] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    expected: Mapped[dict] = mapped_column(JSON, default=dict)  # {"cash": .., "upi": .., "card": .., "refunds": ..}
    counted_cash: Mapped[float] = mapped_column(Float)
    difference: Mapped[float] = mapped_column(Float)
    note: Mapped[str] = mapped_column(String(240), default="")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    user: Mapped[User | None] = relationship()
