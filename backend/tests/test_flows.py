"""End-to-end checks of the main flows, on a throwaway SQLite database."""
import os
import tempfile
from datetime import datetime, timedelta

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
    first = client.post("/api/public/cafes/booking-cafe/reservations", json={"name": "A", "guests": 2, "starts_at": when})
    second = client.post("/api/public/cafes/booking-cafe/reservations", json={"name": "B", "guests": 2, "starts_at": when})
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
