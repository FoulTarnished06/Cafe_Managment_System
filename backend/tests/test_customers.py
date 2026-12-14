"""Guest accounts, and paying ahead when booking or ordering without one."""
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def owner(cafe: str, email: str) -> dict:
    r = client.post("/api/auth/signup", json={"cafe_name": cafe, "owner_name": "Owner", "email": email, "password": "password1"})
    assert r.status_code == 200, r.text
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    c = client.get("/api/admin/cafe", headers=h).json()
    c["hours"] = [{"open": "00:00", "close": "23:59", "closed": False}] * 7
    assert client.put("/api/admin/cafe", headers=h, json=c).status_code == 200
    return h


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_customer_accounts_and_what_they_can_open():
    h = owner("Account Cafe", "owner@account.example")
    owner("Other Cafe", "owner@other.example")
    base = "/api/public/cafes/account-cafe/account"
    me = {"name": "Asha", "email": "Asha@guest.example", "phone": "98765 43210", "password": "password1"}
    s = client.post(f"{base}/signup", json=me).json()
    assert s["customer"]["email"] == "asha@guest.example" and s["token"]
    assert client.post(f"{base}/signup", json=me).status_code == 409
    assert client.post(f"{base}/signup", json={**me, "email": "b@guest.example", "password": "short"}).status_code == 422
    assert client.post(f"{base}/login", json={"email": me["email"], "password": "wrong-one"}).status_code == 401
    token = client.post(f"{base}/login", json={"email": me["email"], "password": "password1"}).json()["token"]
    assert client.get(base, headers=bearer(token)).json()["customer"]["name"] == "Asha"
    assert client.get(base).status_code == 401

    # A guest's login never opens a staff or admin page, and means nothing at another cafe.
    assert client.get("/api/auth/me", headers=bearer(token)).status_code == 401
    assert client.get("/api/staff/orders", headers=bearer(token)).status_code == 401
    assert client.get("/api/admin/cafe", headers=bearer(token)).status_code == 401
    assert client.get("/api/public/cafes/other-cafe/account", headers=bearer(token)).status_code == 401
    # Nor does a staff login count as a guest account.
    assert client.get(base, headers=h).status_code == 401
    # The same email can have an account at another cafe.
    assert client.post("/api/public/cafes/other-cafe/account/signup", json=me).status_code == 200


def test_booking_without_an_account_pays_a_deposit_that_comes_off_the_bill():
    h = owner("Deposit Cafe", "owner@deposit.example")
    table = client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 4}).json()
    client.post("/api/admin/tables", headers=h, json={"number": 2, "seats": 4})
    chai = client.post("/api/admin/menu", headers=h, json={"name": "Chai", "price": 90}).json()
    cake = client.post("/api/admin/menu", headers=h, json={"name": "Cake", "price": 150}).json()
    url = "/api/public/cafes/deposit-cafe/reservations"
    soon = (datetime.now() + timedelta(minutes=20)).replace(second=0, microsecond=0).isoformat()

    # Without an account: a phone number and a way to pay are needed.
    assert client.post(url, json={"name": "Ravi", "guests": 2, "starts_at": soon, "method": "upi"}).status_code == 422
    assert client.post(url, json={"name": "Ravi", "phone": "9876543210", "guests": 2, "starts_at": soon}).status_code == 422
    b = client.post(url, json={"name": "Ravi", "phone": "9876543210", "guests": 2, "starts_at": soon, "method": "upi"}).json()
    assert b["deposit"] == 200 and b["receipt"]  # 100 a head by default
    assert client.get(f"/api/public/receipts/{b['receipt']}").json()["amount"] == 200
    page = client.get(f"/api/public/bookings/{b['token']}").json()
    assert page["deposit_left"] == 200 and page["refundable"] is False  # less than two hours away

    # Seated, they order 90 + 150 = 240 at the table; the 200 deposit comes off.
    assert client.post(f"/api/staff/reservations/{b['id']}/status", headers=h, json={"status": "seated"}).json()["status"] == "seated"
    tok = table["token"] if b["table"] == 1 else client.get("/api/admin/tables", headers=h).json()[1]["token"]
    client.post(f"/api/public/tables/{tok}/orders", json={"lines": [{"item_id": chai["id"], "quantity": 1}, {"item_id": cake["id"], "quantity": 1}]})
    bill = client.get(f"/api/public/tables/{tok}/bill").json()
    assert bill["paid"] == 200 and bill["due"] == 40
    assert client.post(f"/api/public/tables/{tok}/pay", json={"method": "card"}).json()["paid"] == 40

    # With an account: no deposit, and the booking shows in the account.
    s = client.post("/api/public/cafes/deposit-cafe/account/signup", json={
        "name": "Meera", "email": "meera@guest.example", "phone": "9876500099", "password": "password1"}).json()
    later = (datetime.now() + timedelta(days=1)).replace(hour=13, minute=0, second=0, microsecond=0).isoformat()
    mine = client.post(url, headers=bearer(s["token"]), json={"guests": 3, "starts_at": later}).json()
    assert mine["deposit"] == 0 and mine["account"] is True and mine["name"] == "Meera"
    acct = client.get("/api/public/cafes/deposit-cafe/account", headers=bearer(s["token"])).json()
    assert acct["bookings"][0]["token"] == mine["token"]


def test_deposit_refunds_and_turning_deposits_off():
    h = owner("Refund Cafe", "owner@refund.example")
    client.post("/api/admin/tables", headers=h, json={"number": 1, "seats": 4})
    client.post("/api/admin/tables", headers=h, json={"number": 2, "seats": 4})
    url = "/api/public/cafes/refund-cafe/reservations"
    guest = {"name": "Zoya", "phone": "9876543211", "guests": 3, "method": "card"}
    tomorrow = (datetime.now() + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)

    # Cancelled well ahead: the deposit goes back.
    early = client.post(url, json={**guest, "starts_at": tomorrow.isoformat()}).json()
    assert client.get(f"/api/public/bookings/{early['token']}").json()["refundable"] is True
    gone = client.post(f"/api/public/bookings/{early['token']}/cancel").json()
    assert gone["deposit_left"] == 0 and gone["deposit_refunded"] == 300
    pays = client.get(f"/api/admin/payments?day={datetime.now().date()}", headers=h).json()
    amounts = [p["amount"] for p in (pays["payments"] if isinstance(pays, dict) else pays)]
    assert 300 in amounts and -300 in amounts

    # Cancelled less than two hours before: the deposit is kept.
    soon = (datetime.now() + timedelta(minutes=30)).replace(second=0, microsecond=0)
    late = client.post(url, json={**guest, "starts_at": soon.isoformat()}).json()
    kept = client.post(f"/api/public/bookings/{late['token']}/cancel").json()
    assert kept["deposit_left"] == 300 and kept["deposit_refunded"] == 0

    # The cafe can turn deposits off.
    c = client.get("/api/admin/cafe", headers=h).json()
    assert c["booking_deposit"] == 100
    c["booking_deposit"] = 0
    client.put("/api/admin/cafe", headers=h, json=c)
    free = client.post(url, json={"name": "Kiran", "phone": "9876543212", "guests": 2, "starts_at": tomorrow.isoformat()}).json()
    assert free["deposit"] == 0 and free["receipt"] is None


def test_pickup_without_an_account_is_paid_when_ordered():
    h = owner("Pickup Cafe", "owner@pickup.example")
    dosa = client.post("/api/admin/menu", headers=h, json={"name": "Dosa", "price": 120}).json()
    when = (datetime.now() + timedelta(minutes=40)).replace(second=0, microsecond=0).isoformat()
    body = {"name": "Dev", "phone": "9876543213", "pickup_at": when, "lines": [{"item_id": dosa["id"], "quantity": 2}]}
    assert client.post("/api/public/cafes/pickup-cafe/takeaway", json=body).status_code == 422  # no way to pay given
    t = client.post("/api/public/cafes/pickup-cafe/takeaway", json={**body, "method": "upi"}).json()
    status = client.get(f"/api/public/takeaway/{t['token']}").json()
    assert status["order"]["paid"] is True and status["due"] == 0 and status["receipt"]
