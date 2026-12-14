"""End-to-end checks of the main flows, on a throwaway SQLite database."""
import os
import tempfile
from datetime import date, datetime, timedelta

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def signup(name: str, email: str) -> dict:
    r = client.post("/api/auth/signup", json={"cafe_name": name, "owner_name": "Owner", "email": email, "password": "password1"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_cafe_setup_order_and_payment():
    h = signup("Test Cafe", "owner@test.example")
    milk = client.post("/api/admin/ingredients", headers=h, json={
        "name": "Milk", "unit": "ml", "stock": 5000, "reorder_level": 1000, "cost_per_unit": 0.06, "shelf_life_days": 5}).json()
    chai = client.post("/api/admin/menu", headers=h, json={
        "name": "Chai", "price": 90, "recipe": [{"ingredient_id": milk["id"], "quantity": 150}]}).json()
    assert chai["cost"] == 9.0
    table = client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 4}).json()

    cafe = client.get("/api/admin/cafe", headers=h).json()
    assert cafe["hero_photos"], "a new cafe starts with library photos"
    cafe["hours"] = [{"open": "00:00", "close": "23:59", "closed": False}] * 7
    assert client.put("/api/admin/cafe", headers=h, json=cafe).status_code == 200

    # Page changes wait as a draft until published.
    cafe.update(theme="irani", layout="menu-first", sections=["menu", "visit"])
    assert client.put("/api/admin/cafe/page", headers=h, json=cafe).json()["has_draft"] is True
    assert client.get("/api/public/cafes/test-cafe").json()["cafe"]["theme"] == "editorial-motion"
    assert client.get("/api/admin/cafe/preview", headers=h).json()["cafe"]["layout"] == "menu-first"
    assert client.post("/api/admin/cafe/publish", headers=h).json()["has_draft"] is False
    live = client.get("/api/public/cafes/test-cafe").json()["cafe"]
    assert (live["theme"], live["sections"]) == ("irani", ["menu", "visit"])
    assert "Wikimedia Commons" in live["library_credits"]

    order = client.post(f"/api/public/tables/{table['token']}/orders",
                        json={"lines": [{"item_id": chai["id"], "quantity": 2}]}).json()
    assert order["total"] == 180
    assert client.get("/api/staff/orders", headers=h).json()[0]["id"] == order["id"]
    assert client.post(f"/api/staff/orders/{order['id']}/status", headers=h, json={"status": "ready"}).json()["status"] == "ready"

    assert client.post(f"/api/public/tables/{table['token']}/pay", json={"method": "upi"}).json()["paid"] == 180
    assert client.get("/api/admin/ingredients", headers=h).json()[0]["stock"] == 4700  # two servings of milk used
    assert client.post(f"/api/public/tables/{table['token']}/pay", json={"method": "upi"}).status_code == 409


def test_bookings_do_not_double_book():
    h = signup("Booking Cafe", "owner@booking.example")
    client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 2})
    cafe = client.get("/api/admin/cafe", headers=h).json()
    cafe["hours"] = [{"open": "00:00", "close": "23:59", "closed": False}] * 7
    client.put("/api/admin/cafe", headers=h, json=cafe)
    when = (datetime.now() + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0).isoformat()
    first = client.post("/api/public/cafes/booking-cafe/reservations", json={"name": "A", "phone": "9876500010", "method": "upi", "guests": 2, "starts_at": when})
    second = client.post("/api/public/cafes/booking-cafe/reservations", json={"name": "B", "phone": "9876500010", "method": "upi", "guests": 2, "starts_at": when})
    assert first.status_code == 200 and second.status_code == 409


def test_cafes_cannot_see_each_other():
    a = signup("Cafe A", "a@cafes.example")
    b = signup("Cafe B", "b@cafes.example")
    item = client.post("/api/admin/menu", headers=a, json={"name": "Tea", "price": 50}).json()
    assert client.put(f"/api/admin/menu/{item['id']}", headers=b, json={"name": "Stolen", "price": 1}).status_code == 404
    assert client.get("/api/admin/menu", headers=b).json() == []


def test_staff_cannot_open_admin():
    h = signup("Role Cafe", "owner@roles.example")
    client.post("/api/admin/staff", headers=h, json={"name": "K", "email": "k@roles.example", "role": "kitchen",
                                                      "hourly_wage": 100, "password": "password1"})
    t = client.post("/api/auth/login", json={"email": "k@roles.example", "password": "password1"}).json()["token"]
    k = {"Authorization": f"Bearer {t}"}
    assert client.get("/api/staff/orders", headers=k).status_code == 200
    assert client.get("/api/admin/menu", headers=k).status_code == 403


def test_starter_menu_tables_and_diet_marks():
    h = signup("Starter Cafe", "owner@starter.example")
    items = client.post("/api/admin/menu/templates", headers=h, json={"template": "chai-snacks"}).json()
    assert len(items) == 8 and all(i["photo"] for i in items)
    assert len(client.post("/api/admin/menu/templates", headers=h, json={"template": "chai-snacks"}).json()) == 8
    chai = next(i for i in items if i["name"] == "Masala chai")
    assert (chai["diet"], chai["allergens"]) == ("veg", ["milk"])
    bad = {**chai, "allergens": ["glitter"]}
    assert client.put(f"/api/admin/menu/{chai['id']}", headers=h, json=bad).status_code == 422
    tables = client.post("/api/admin/tables/bulk", headers=h, json={"count": 6, "seats": 4}).json()
    assert [t["number"] for t in tables] == [1, 2, 3, 4, 5, 6]
    menu = client.get("/api/public/cafes/starter-cafe").json()["menu"]
    assert menu[0]["diet"] == "veg"


def test_forecast_waits_for_enough_history():
    h = signup("New Cafe", "owner@new.example")
    assert client.get("/api/admin/forecast", headers=h).json()["ready"] is False


def test_staff_invite_clock_pay_leave_and_swap():
    h = signup("People Cafe", "owner@people.example")
    made = client.post("/api/admin/staff", headers=h, json={"name": "Asha", "email": "asha@people.example", "role": "floor",
                                                            "hourly_wage": 150}).json()
    assert made["invite_path"]
    token = made["invite_path"].rsplit("/", 1)[1]
    assert client.get(f"/api/auth/invite/{token}").json()["cafe"] == "People Cafe"
    a = {"Authorization": f"Bearer {client.post(f'/api/auth/invite/{token}', json={'password': 'password9'}).json()['token']}"}
    assert client.get(f"/api/auth/invite/{token}").status_code == 404  # used once

    assert client.post("/api/staff/clock", headers=a, json={"action": "in"}).json()["clocked_in_at"]
    assert client.post("/api/staff/clock", headers=a, json={"action": "in"}).status_code == 409
    client.post("/api/staff/clock", headers=a, json={"action": "out"})
    pay = client.get("/api/staff/pay", headers=a).json()
    assert len(pay["entries"]) == 1 and pay["approved_hours"] == 0
    waiting = client.get("/api/admin/approvals", headers=h).json()["time"]
    assert len(waiting) == 1
    client.post("/api/admin/time/approve-all", headers=h)
    assert client.get("/api/admin/approvals", headers=h).json()["time"] == []

    # Fix the entry to 8 hours and check the pay.
    e = waiting[0]
    start = datetime.now().replace(hour=8, minute=0, second=0, microsecond=0)
    client.post(f"/api/admin/time/{e['id']}", headers=h, json={"approved": True, "clock_in": start.isoformat(),
                                                                "clock_out": (start + timedelta(hours=8)).isoformat()})
    rows = client.get("/api/admin/payroll", headers=h).json()["people"]
    assert next(r for r in rows if r["name"] == "Asha")["pay"] == 1200

    # Time off takes the shift off the rota once approved.
    me = client.get("/api/staff/me", headers=a).json()
    day = date.today() + timedelta(days=5)
    shift = client.post("/api/admin/shifts", headers=h, json={"user_id": me["id"], "starts_at": f"{day}T09:00", "ends_at": f"{day}T17:00"}).json()
    leave = client.post("/api/staff/leave", headers=a, json={"start": day.isoformat(), "end": day.isoformat()}).json()
    client.post(f"/api/admin/leave/{leave['id']}", headers=h, json={"approve": True})
    assert client.get("/api/staff/shifts", headers=a).json()["mine"] == []

    # A shift offered, taken by a colleague, then approved, moves to them.
    b_user = client.post("/api/admin/staff", headers=h, json={"name": "Ravi", "email": "ravi@people.example", "role": "kitchen",
                                                              "hourly_wage": 140, "password": "password8"}).json()
    b = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'email': 'ravi@people.example', 'password': 'password8'}).json()['token']}"}
    later = date.today() + timedelta(days=6)
    shift = client.post("/api/admin/shifts", headers=h, json={"user_id": me["id"], "starts_at": f"{later}T09:00", "ends_at": f"{later}T17:00"}).json()
    offer = client.post(f"/api/staff/shifts/{shift['id']}/offer", headers=a, json={}).json()
    assert [s["id"] for s in client.get("/api/staff/swaps", headers=b).json()["offered"]] == [offer["id"]]
    client.post(f"/api/staff/swaps/{offer['id']}/take", headers=b)
    client.post(f"/api/admin/swaps/{offer['id']}", headers=h, json={"approve": True})
    assert [s["id"] for s in client.get("/api/staff/shifts", headers=b).json()["mine"]] == [shift["id"]]
    assert b_user["invite_path"] is None


def test_options_gst_discount_split_void_refund_move_and_takeaway():
    h = signup("Bill Cafe", "owner@bill.example")
    cafe = client.get("/api/admin/cafe", headers=h).json()
    cafe["hours"] = [{"open": "00:00", "close": "23:59", "closed": False}] * 7
    client.put("/api/admin/cafe", headers=h, json=cafe)
    latte = client.post("/api/admin/menu", headers=h, json={"name": "Latte", "price": 200, "options": [
        {"name": "Size", "required": True, "choices": [{"name": "Regular", "price": 0}, {"name": "Large", "price": 50}]},
        {"name": "Milk", "choices": [{"name": "Oat milk", "price": 30}]}]}).json()
    t1 = client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 4}).json()
    t2 = client.post("/api/admin/tables", headers=h, json={"number": 2, "seats": 4}).json()

    bad = client.post(f"/api/public/tables/{t1['token']}/orders", json={"lines": [{"item_id": latte["id"], "quantity": 1}]})
    assert bad.status_code == 422  # size is required
    o = client.post(f"/api/public/tables/{t1['token']}/orders", json={"lines": [
        {"item_id": latte["id"], "quantity": 2, "options": ["Large", "Oat milk"]},
        {"item_id": latte["id"], "quantity": 1, "options": ["Regular"]}]}).json()
    assert o["total"] == 2 * 280 + 200  # GST is inside the prices by default
    assert o["tax"] == round(760 * 0.05 / 1.05, 2)

    # Void the regular latte before paying, then take 10% off.
    regular = next(l for l in o["lines"] if l["options"] == ["Regular"])
    client.post(f"/api/staff/lines/{regular['id']}/void", headers=h, json={"reason": "Sent by mistake"})
    after = client.post(f"/api/staff/tables/{t1['id']}/discount", headers=h, json={"percent": 10, "note": "Regulars"}).json()
    assert after["total"] == 504

    # Move the bill to table 2, then split it between two people.
    assert client.post(f"/api/staff/tables/{t1['id']}/move", headers=h, json={"to_table_id": t2["id"]}).json()["to"] == 2
    first = client.post(f"/api/public/tables/{t2['token']}/pay", json={"method": "upi", "amount": 252}).json()
    assert first["left"] == 252
    second = client.post(f"/api/public/tables/{t2['token']}/pay", json={"method": "card", "amount": 252}).json()
    assert second["left"] == 0
    r = client.get(f"/api/public/receipts/{second['receipt']}").json()
    assert r["amount"] == 252 and r["split"] is True and r["receipt_no"]

    # Refund one large latte after paying: admin only.
    line = next(l for l in o["lines"] if l["options"] == ["Large", "Oat milk"])
    refund = client.post(f"/api/staff/lines/{line['id']}/void", headers=h, json={"reason": "Spilled", "method": "upi"}).json()
    assert refund["refunded"] > 0 and refund["receipt"]

    # Takeaway from the cafe page, by a guest with an account: they pay when they like.
    when = (datetime.now() + timedelta(hours=1)).replace(second=0, microsecond=0).isoformat()
    kim = client.post("/api/public/cafes/bill-cafe/account/signup", json={"name": "Kim", "email": "kim@guest.example", "phone": "9876500000",
                                                                         "password": "password1"}).json()
    t = client.post("/api/public/cafes/bill-cafe/takeaway", headers={"Authorization": f"Bearer {kim['token']}"},
                    json={"pickup_at": when, "lines": [{"item_id": latte["id"], "quantity": 1, "options": ["Regular"]}]}).json()
    assert t["kind"] == "takeaway" and t["token"]
    assert client.get("/api/staff/takeaway", headers=h).json()[0]["customer_name"] == "Kim"
    assert client.post(f"/api/public/takeaway/{t['token']}/pay", json={"method": "upi"}).json()["paid"] == 200
    assert client.get(f"/api/public/takeaway/{t['token']}").json()["receipt"]


def test_waste_counts_sold_out_and_purchase_orders():
    h = signup("Stock Cafe", "owner@stock.example")
    buns = client.post("/api/admin/ingredients", headers=h, json={"name": "Buns", "unit": "pcs", "stock": 10, "reorder_level": 4,
                                                                  "cost_per_unit": 12, "shelf_life_days": 3}).json()
    item = client.post("/api/admin/menu", headers=h, json={"name": "Bun maska", "price": 80,
                                                           "recipe": [{"ingredient_id": buns["id"], "quantity": 2}]}).json()
    assert client.post("/api/staff/waste", headers=h, json={"ingredient_id": buns["id"], "quantity": 3, "reason": "expired"}).json()["stock"] == 7
    count = client.post("/api/staff/stock-count", headers=h, json={"counts": [{"ingredient_id": buns["id"], "counted": 1}]}).json()
    assert count["lines"][0]["difference"] == -6 and count["value"] == -72
    assert client.get("/api/admin/stock-counts", headers=h).json()[0]["counted"] == 1
    menu = client.get("/api/public/cafes/stock-cafe").json()["menu"]
    assert next(m for m in menu if m["id"] == item["id"])["sold_out"] is True  # one bun left, two needed

    sup = client.post("/api/admin/suppliers", headers=h, json={"name": "Daily Bakery", "phone": "020 0000"}).json()
    po = client.post("/api/admin/purchase-orders", headers=h, json={"supplier_id": sup["id"], "lines": [{"ingredient_id": buns["id"], "quantity": 30}]}).json()
    assert po["total"] == 360 and po["status"] == "draft"
    assert client.post(f"/api/admin/purchase-orders/{po['id']}/status", headers=h, json={"status": "sent"}).json()["status"] == "sent"
    client.post(f"/api/admin/purchase-orders/{po['id']}/status", headers=h, json={"status": "received"})
    assert client.get("/api/staff/ingredients", headers=h).json()[0]["stock"] == 31
    menu = client.get("/api/public/cafes/stock-cafe").json()["menu"]
    assert next(m for m in menu if m["id"] == item["id"])["sold_out"] is False
    assert client.get("/api/staff/kitchen-times", headers=h).json()["count"] == 0


def test_booking_link_waitlist_loyalty_and_feedback():
    h = signup("Guest Cafe", "owner@guest.example")
    client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 2})
    cafe = client.get("/api/admin/cafe", headers=h).json()
    cafe.update(hours=[{"open": "00:00", "close": "23:59", "closed": False}] * 7, loyalty_stamps=2, loyalty_reward="A free chai")
    client.put("/api/admin/cafe", headers=h, json=cafe)
    when = (datetime.now() + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0).isoformat()

    first = client.post("/api/public/cafes/guest-cafe/reservations", json={"name": "A", "phone": "9876500010", "method": "upi", "guests": 2, "starts_at": when}).json()
    assert client.post("/api/public/cafes/guest-cafe/reservations", json={"name": "B", "phone": "9876500010", "method": "upi", "guests": 2, "starts_at": when}).status_code == 409
    wait = client.post("/api/public/cafes/guest-cafe/waitlist", json={"name": "B", "phone": "9876500001", "guests": 2, "wanted_at": when}).json()
    assert client.get(f"/api/public/waitlist/{wait['token']}").json()["status"] == "waiting"
    assert client.post(f"/api/public/bookings/{first['token']}/confirm").json()["confirmed"] is True
    client.post(f"/api/public/bookings/{first['token']}/cancel")
    now = client.get(f"/api/public/waitlist/{wait['token']}").json()
    assert now["status"] == "booked" and now["booking_token"]

    # Loyalty: a stamp per paid bill; two stamps earn the reward.
    chai = client.post("/api/admin/menu", headers=h, json={"name": "Chai", "price": 60}).json()
    t = client.get("/api/admin/tables", headers=h).json()[0]
    receipts = []
    for _ in range(2):
        client.post(f"/api/public/tables/{t['token']}/orders", json={"lines": [{"item_id": chai["id"], "quantity": 1}]})
        receipts.append(client.post(f"/api/public/tables/{t['token']}/pay", json={"method": "upi"}).json()["receipt"])
    client.post(f"/api/public/receipts/{receipts[0]}/stamp", json={"phone": "98765 43210"})
    assert client.post(f"/api/public/receipts/{receipts[0]}/stamp", json={"phone": "98765 43210"}).status_code == 409
    card = client.post(f"/api/public/receipts/{receipts[1]}/stamp", json={"phone": "+91 98765 43210"}).json()
    assert card["rewards_ready"] == 1
    assert client.post("/api/staff/loyalty/9876543210/redeem", headers=h).json()["rewards_ready"] == 0

    # Feedback, once per bill, seen by the admin.
    assert client.post(f"/api/public/receipts/{receipts[0]}/feedback", json={"rating": 4, "comment": "Good chai"}).json()["ok"]
    assert client.post(f"/api/public/receipts/{receipts[0]}/feedback", json={"rating": 5}).status_code == 409
    fb = client.get("/api/admin/feedback", headers=h).json()
    assert fb["count"] == 1 and fb["average"] == 4


def test_close_out_expenses_report_and_csv():
    h = signup("Report Cafe", "owner@report.example")
    milk = client.post("/api/admin/ingredients", headers=h, json={"name": "Milk", "unit": "ml", "stock": 9000, "reorder_level": 0,
                                                                  "cost_per_unit": 0.1, "shelf_life_days": 5}).json()
    tea = client.post("/api/admin/menu", headers=h, json={"name": "Tea", "price": 105, "recipe": [{"ingredient_id": milk["id"], "quantity": 100}]}).json()
    t = client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 2}).json()
    for method in ("cash", "upi"):
        o = client.post(f"/api/public/tables/{t['token']}/orders", json={"lines": [{"item_id": tea["id"], "quantity": 2}]}).json()
        client.post(f"/api/public/tables/{t['token']}/pay", json={"method": method})
    client.post(f"/api/staff/lines/{o['lines'][0]['id']}/void", headers=h, json={"reason": "Cold", "method": "upi"})

    day = client.get("/api/staff/close-out", headers=h).json()
    assert day["expected"]["cash"] == 210 and day["expected"]["upi"] == 0 and day["expected"]["refunds"] == 210
    closed = client.post("/api/staff/close-out", headers=h, json={"counted_cash": 200, "note": "Ten short"}).json()
    assert closed["closed"]["difference"] == -10
    assert client.post("/api/staff/close-out", headers=h, json={"counted_cash": 200}).status_code == 409

    client.post("/api/admin/expenses", headers=h, json={"day": date.today().isoformat(), "category": "rent", "amount": 1000})
    r = client.get("/api/admin/report", headers=h).json()
    assert r["orders"] == 2 and r["items"][0]["name"] == "Tea" and r["items"][0]["quantity"] == 2
    assert r["profit"]["expenses"] == {"rent": 1000} and r["refunds"] == 210
    assert r["profit"]["ingredients"] == 20  # two teas still on the bill, 100 ml at 0.1 each
    csv_days = client.get("/api/admin/report.csv", headers=h)
    assert csv_days.headers["content-type"].startswith("text/csv") and "Day,Orders,Sales" in csv_days.text
    assert "Tea,2" in client.get("/api/admin/report.csv?kind=items", headers=h).text
    pays = client.get("/api/admin/payments", headers=h).json()
    assert len(pays) == 3 and any(p["amount"] < 0 for p in pays)
