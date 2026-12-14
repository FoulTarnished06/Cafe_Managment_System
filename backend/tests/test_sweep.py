"""A sweep over every remaining function, so each one in CHECKLIST.md is exercised at least once.

Part one builds a demo cafe with real history and checks the learned features against it. Part two walks
through the editors and screens one by one.
"""
import io
from datetime import date, datetime, timedelta

from fastapi.testclient import TestClient

from app import seed
from app.db import SessionLocal
from app.main import app

client = TestClient(app)
PW = seed.DEMO_PASSWORD


def login(email: str, password: str = PW) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def demo() -> tuple[dict, dict, str]:
    """One demo cafe with 60 days of generated sales (enough to train the forecast), built once."""
    if not hasattr(demo, "made"):
        seed.HISTORY_DAYS = 60
        spec = dict(seed.DEMO_CAFES[0], slug="sweep-cafe", name="Sweep Cafe", owner=("Owner", "owner@sweep.example"))
        with SessionLocal() as db:
            seed.upgrade()
            seed.build_cafe(db, spec)
        demo.made = (login("owner@sweep.example"), login("arjun@sweepcafe.example"), "sweep-cafe")
    return demo.made


def test_health_and_me():
    assert client.get("/api/health").json()["ok"] is True
    h, k, _ = demo()
    assert client.get("/api/auth/me", headers=h).json()["user"]["role"] == "admin"
    assert client.get("/api/auth/me", headers=k).json()["user"]["role"] == "kitchen"


def test_learned_features_on_real_history():
    h, _, slug = demo()
    over = client.get("/api/admin/overview", headers=h).json()
    assert over and isinstance(over, dict)
    fc = client.get("/api/admin/forecast", headers=h).json()
    assert fc["ready"] is True and fc["accuracy"]["model_error"] >= 0
    assert client.post("/api/admin/forecast/refresh", headers=h).status_code == 200
    waste = client.get("/api/admin/waste", headers=h).json()
    assert set(waste) >= {"at_risk", "reorder", "bakes"}
    sim = client.post("/api/admin/simulate", headers=h, json={"price_change": 10, "staff_per_shift": 3, "stock_buffer": 10}).json()
    assert "next_week" in sim or sim
    table = client.get("/api/admin/tables", headers=h).json()[0]
    menu = client.get(f"/api/public/tables/{table['token']}").json()["menu"]
    chai = next(m for m in menu if m["name"] == "Masala chai")
    assert "suggestion" in client.post(f"/api/public/tables/{table['token']}/suggest", json={"item_ids": [chai["id"]]}).json()
    # Purchase orders drafted from the reorder list, then edited.
    if waste["reorder"]:
        made = client.post("/api/admin/purchase-orders/from-reorders", headers=h).json()
        po = made[0]
        sups = client.get("/api/admin/suppliers", headers=h).json()
        changed = client.put(f"/api/admin/purchase-orders/{po['id']}", headers=h, json={
            "supplier_id": sups[0]["id"], "lines": [{"ingredient_id": l["ingredient_id"], "quantity": l["quantity"] + 1} for l in po["lines"]]}).json()
        assert changed["supplier_id"] == sups[0]["id"]
        assert any(p["id"] == po["id"] for p in client.get("/api/admin/purchase-orders", headers=h).json())


def test_table_service_from_the_staff_side():
    h, k, slug = demo()
    table = client.get("/api/admin/tables", headers=h).json()[1]
    item = client.get(f"/api/public/tables/{table['token']}").json()["menu"][7]  # Bun maska, no options
    client.post(f"/api/public/tables/{table['token']}/orders", json={"lines": [{"item_id": item["id"], "quantity": 1}]})
    assert client.get(f"/api/public/tables/{table['token']}/bill").json()["due"] > 0
    floor = client.get("/api/staff/floor", headers=k).json()
    assert any(t["id"] == table["id"] and t["bill"] > 0 for t in floor)
    paid = client.post(f"/api/staff/tables/{table['id']}/pay", headers=k, json={"method": "cash"}).json()
    assert paid["left"] == 0 and paid["receipt"]
    with client.websocket_connect(f"/api/staff/live?token={k['Authorization'].split()[1]}") as ws:
        ws.send_text("ping")


def test_pickup_paid_at_the_counter():
    h, k, slug = demo()
    menu = client.get(f"/api/public/cafes/{slug}").json()["menu"]
    cafe = client.get("/api/admin/cafe", headers=h).json()
    cafe["hours"] = [{"open": "00:00", "close": "23:59", "closed": False}] * 7
    client.put("/api/admin/cafe", headers=h, json=cafe)
    when = (datetime.now() + timedelta(minutes=40)).replace(second=0, microsecond=0).isoformat()
    dev = client.post(f"/api/public/cafes/{slug}/account/signup", json={"name": "Dev", "email": "dev@guest.example", "phone": "9876500002",
                                                                       "password": "password1"}).json()
    t = client.post(f"/api/public/cafes/{slug}/takeaway", headers={"Authorization": f"Bearer {dev['token']}"},
                    json={"pickup_at": when, "lines": [{"item_id": menu[7]["id"], "quantity": 2}]}).json()
    assert client.post(f"/api/staff/takeaway/{t['id']}/pay", headers=k, json={"method": "cash"}).json()["paid"] == t["total"]


def test_editors_menu_stock_tables_staff_shifts():
    h, k, slug = demo()
    templates = client.get("/api/admin/menu/templates", headers=h).json()
    assert {t["id"] for t in templates} == {"coffee-bar", "chai-snacks", "bakery", "all-day"}
    item = client.post("/api/admin/menu", headers=h, json={"name": "Test dish", "price": 99}).json()
    assert client.delete(f"/api/admin/menu/{item['id']}", headers=h).json()["ok"]
    g = client.post("/api/admin/ingredients", headers=h, json={"name": "Saffron", "unit": "g", "stock": 5, "reorder_level": 1,
                                                               "cost_per_unit": 300, "shelf_life_days": 365}).json()
    g["stock"] = 6
    assert client.put(f"/api/admin/ingredients/{g['id']}", headers=h, json=g).json()["stock"] == 6
    assert client.post(f"/api/admin/ingredients/{g['id']}/restock", headers=h, json={"quantity": 4}).json()["stock"] == 10
    assert client.delete(f"/api/admin/ingredients/{g['id']}", headers=h).json()["ok"]
    t = client.post("/api/admin/tables", headers=h, json={"number": 99, "seats": 2}).json()
    assert client.put(f"/api/admin/tables/{t['id']}", headers=h, json={"number": 98, "seats": 6}).json()["seats"] == 6
    assert client.delete(f"/api/admin/tables/{t['id']}", headers=h).json()["ok"]
    staff = client.get("/api/admin/staff", headers=h).json()
    priya = next(s for s in staff if s["name"] == "Priya")
    priya["job_title"] = "Head barista"
    assert client.put(f"/api/admin/staff/{priya['id']}", headers=h, json=priya).json()["job_title"] == "Head barista"
    assert client.post(f"/api/admin/staff/{priya['id']}/invite", headers=h).json()["path"].startswith("/invite/")
    day = date.today() + timedelta(days=20)
    s = client.post("/api/admin/shifts", headers=h, json={"user_id": priya["id"], "starts_at": f"{day}T08:00", "ends_at": f"{day}T16:00"}).json()
    assert any(x["id"] == s["id"] for x in client.get(f"/api/admin/shifts?start={day}", headers=h).json())
    assert client.delete(f"/api/admin/shifts/{s['id']}", headers=h).json()["ok"]
    sup = client.post("/api/admin/suppliers", headers=h, json={"name": "Temp supplier"}).json()
    assert client.put(f"/api/admin/suppliers/{sup['id']}", headers=h, json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"/api/admin/suppliers/{sup['id']}", headers=h).json()["ok"]


def test_page_upload_discard_setup_and_every_style_and_layout():
    h, _, slug = demo()
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 64
    up = client.post("/api/admin/uploads", headers=h, files={"file": ("p.png", io.BytesIO(png), "image/png")}).json()
    assert up["url"].startswith("/uploads/")
    bad = client.post("/api/admin/uploads", headers=h, files={"file": ("p.gif", io.BytesIO(b"GIF8"), "image/gif")})
    assert bad.status_code == 422
    cafe = client.get("/api/admin/cafe", headers=h).json()
    themes = ["editorial-motion", "editorial", "editorial-green", "green", "homely", "irani", "terminal", "minimalism", "brutalism",
              "constructivism", "swiss", "editorial-style", "hand-drawn", "retro", "flat", "bento"]
    layouts = ["photo-first", "menu-first", "magazine", "split", "one-screen", "gallery", "booking-first", "story-first", "broadsheet"]
    for theme in themes:
        assert client.put("/api/admin/cafe/page", headers=h, json={**cafe, "theme": theme}).status_code == 200, theme
    for layout in layouts:
        assert client.put("/api/admin/cafe/page", headers=h, json={**cafe, "layout": layout}).status_code == 200, layout
    assert client.put("/api/admin/cafe/page", headers=h, json={**cafe, "theme": "neon"}).status_code == 422
    assert client.post("/api/admin/cafe/discard", headers=h).json()["has_draft"] is False
    assert client.post("/api/admin/setup/done", headers=h).json()["setup_done"] is True


def test_staff_self_service_and_admin_lists():
    h, k, slug = demo()
    me = client.put("/api/staff/me", headers=k, json={"name": "Arjun", "phone": "98200 00000"}).json()
    assert me["phone"] == "98200 00000"
    week = [{"off": d == 6, "from": "09:00", "to": "17:00"} for d in range(7)]
    assert client.put("/api/staff/me/availability", headers=k, json=week).json()["availability"][6]["off"] is True
    assert client.post("/api/staff/me/password", headers=k, json={"current": "wrong", "new": "newpassword1"}).status_code == 422
    assert client.post("/api/staff/me/password", headers=k, json={"current": PW, "new": PW}).json()["ok"]
    assert client.get("/api/staff/team", headers=k).json()
    leave = client.post("/api/staff/leave", headers=k, json={"start": (date.today() + timedelta(days=30)).isoformat(),
                                                             "end": (date.today() + timedelta(days=31)).isoformat()}).json()
    assert any(r["id"] == leave["id"] for r in client.get("/api/staff/leave", headers=k).json())
    assert client.delete(f"/api/staff/leave/{leave['id']}", headers=k).json()["ok"]
    mine = client.get("/api/staff/shifts", headers=k).json()["mine"]
    future = next(s for s in mine if datetime.fromisoformat(s["starts_at"]) > datetime.now() + timedelta(days=1))
    offer = client.post(f"/api/staff/shifts/{future['id']}/offer", headers=k, json={}).json()
    assert client.delete(f"/api/staff/swaps/{offer['id']}", headers=k).json()["ok"]
    assert isinstance(client.get("/api/staff/waste", headers=k).json(), list)
    assert client.get("/api/admin/payroll.csv?kind=month", headers=h).text.startswith("Name,")
    assert isinstance(client.get("/api/admin/staff", headers=h).json(), list)


def test_bookings_waitlist_and_staff_tools():
    h, k, slug = demo()
    cafe = client.get("/api/admin/cafe", headers=h).json()
    when = (datetime.now() + timedelta(days=3)).replace(hour=11, minute=0, second=0, microsecond=0)
    b = client.post(f"/api/public/cafes/{slug}/reservations", json={"name": "Sweep", "phone": "9876500010", "method": "upi", "guests": 8, "starts_at": when.isoformat()}).json()
    assert client.get(f"/api/public/bookings/{b['token']}").json()["name"] == "Sweep"
    assert any(r["id"] == b["id"] for r in client.get(f"/api/admin/reservations?day={when.date()}", headers=h).json())
    staff_view = client.get(f"/api/staff/reservations?day={when.date()}", headers=k).json()
    assert any(r["id"] == b["id"] for r in staff_view)
    full = client.post(f"/api/public/cafes/{slug}/reservations", json={"name": "Late", "phone": "9876500010", "method": "upi", "guests": 8, "starts_at": when.isoformat()})
    assert full.status_code == 409  # one table seats eight
    w = client.post(f"/api/public/cafes/{slug}/waitlist", json={"name": "Late", "phone": "9876500003", "guests": 8, "wanted_at": when.isoformat()}).json()
    assert any(x["id"] == w["id"] for x in client.get("/api/staff/waitlist", headers=k).json())
    assert client.post(f"/api/staff/waitlist/{w['id']}/book", headers=k).status_code == 409  # still full
    assert client.post(f"/api/staff/reservations/{b['id']}/status", headers=k, json={"status": "cancelled"}).json()["status"] == "cancelled"
    assert client.get(f"/api/public/waitlist/{w['token']}").json()["status"] == "booked"  # booked in by the cancellation
    w2 = client.post(f"/api/public/cafes/{slug}/waitlist", json={"name": "Other", "phone": "9876500004", "guests": 2, "wanted_at": when.isoformat()}).json()
    assert client.post(f"/api/staff/waitlist/{w2['id']}/remove", headers=k).json()["ok"]
    card = client.get("/api/staff/loyalty/9876500004", headers=k).json()
    assert card["stamps"] == 0 and card["needed"] == cafe["loyalty_stamps"]
    assert "cards" in client.get("/api/admin/loyalty", headers=h).json()


def test_money_lists():
    h, k, slug = demo()
    ex = client.post("/api/admin/expenses", headers=h, json={"day": date.today().isoformat(), "category": "repairs", "amount": 500}).json()
    assert any(x["id"] == ex["id"] for x in client.get("/api/admin/expenses", headers=h).json())
    assert client.delete(f"/api/admin/expenses/{ex['id']}", headers=h).json()["ok"]
    client.post("/api/staff/close-out", headers=k, json={"counted_cash": 0, "day": (date.today() - timedelta(days=1)).isoformat()})
    assert client.get("/api/admin/close-outs", headers=h).json()[0]["day"] == (date.today() - timedelta(days=1)).isoformat()
    report = client.get("/api/admin/report?start=" + (date.today() - timedelta(days=30)).isoformat(), headers=h).json()
    assert report["orders"] > 100 and report["items"]
