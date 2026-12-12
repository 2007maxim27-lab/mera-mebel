from datetime import date,timedelta
"""Run with: python -m pytest -q"""
import sqlite3
import pytest
from fastapi.testclient import TestClient
from server import app as server


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "DB_PATH", tmp_path / "mera-test.sqlite3")
    with TestClient(server.app) as test_client:
        yield test_client


def register(client, email="tester@example.org"):
    resp = client.post("/api/auth/register", json={"name": "Тестовый студент", "email": email, "password": "StrongPass123!"})
    assert resp.status_code == 201, resp.text
    return resp.json()["csrf_token"]


def test_seed_and_catalog_endpoints(client):
    products = client.get("/api/products").json()
    assert len(products) >= 15
    assert all(item["width"] > 0 and item["price"] > 0 for item in products)
    assert client.get("/api/products/1").json()["name"] == "Диван «Осло»"
    assert client.get("/api/products/999").status_code == 404
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/docs").status_code == 200


def test_registration_auth_and_argon2_hash(client):
    csrf = register(client)
    assert client.get("/api/auth/me").json()["user"]["email"] == "tester@example.org"
    with sqlite3.connect(server.DB_PATH) as con:
        record = con.execute("SELECT password_hash FROM users").fetchone()[0]
        assert record.startswith("$argon2id$")
        assert record != "StrongPass123!"
        row = con.execute("SELECT token_hash FROM sessions").fetchone()[0]
        assert len(row) == 64
    assert client.post("/api/auth/register", json={"name": "Другой", "email": "tester@example.org", "password": "StrongPass123!"}).status_code == 409
    assert client.post("/api/auth/login", json={"email": "tester@example.org", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/logout").status_code == 403
    assert client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf}).status_code == 200
    assert client.get("/api/auth/me").status_code == 401
    logged = client.post("/api/auth/login", json={"email": "tester@example.org", "password": "StrongPass123!"})
    assert logged.status_code == 200


def test_cart_access_check_and_persistence(client):
    assert client.get("/api/cart").status_code == 401
    csrf = register(client)
    payload = {"items": [{"product_id": 1, "quantity": 2}, {"product_id": 7, "quantity": 1}]}
    assert client.put("/api/cart", json=payload).status_code == 403
    assert client.put("/api/cart", json=payload, headers={"X-CSRF-Token": csrf}).status_code == 200
    assert client.get("/api/cart").json() == {"1": 2, "7": 1}
    assert client.put("/api/cart", json={"items": [{"product_id": 999, "quantity": 1}]}, headers={"X-CSRF-Token": csrf}).status_code == 404
    assert client.get("/api/cart").json() == {"1": 2, "7": 1}
    assert client.put("/api/cart", json={"items": [{"product_id": 1, "quantity": 21}]}, headers={"X-CSRF-Token": csrf}).status_code == 422


def test_plan_layout_collision_user_isolation(client):
    csrf = register(client)
    plan = {"name": "Гостиная", "room_width": 500, "room_length": 400, "room_height": 270,
            "items": [{"product_id": 1, "x": 0, "y": 0, "rotated": False},
                      {"product_id": 3, "x": 11, "y": 0, "rotated": False}]}
    r = client.post("/api/plans", json=plan, headers={"X-CSRF-Token": csrf})
    assert r.status_code == 201, r.text
    plan_id = r.json()["id"]
    assert len(client.get("/api/plans").json()) == 1
    assert client.get(f"/api/plans/{plan_id}").json()["items"][0]["product_id"] == 1
    plan["items"][1]["x"] = 1
    assert client.post("/api/plans", json=plan, headers={"X-CSRF-Token": csrf}).status_code == 422
    plan["items"][1]["x"] = 17
    assert client.post("/api/plans", json=plan, headers={"X-CSRF-Token": csrf}).status_code == 422
    # logging out and logging in as another user does not expose the first user's plan
    client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    register(client, "other@example.org")
    assert client.get(f"/api/plans/{plan_id}").status_code == 404
    assert client.get("/api/plans").json() == []


def test_contact_saved(client):
    payload = {"name": "Иван", "phone": "+79161234567", "email": "ivan@example.org",
               "topic": "Вопрос по заказу", "message": "Подскажите размеры мебели", "agree": True}
    assert client.post("/api/feedback", json=payload).status_code == 201
    with sqlite3.connect(server.DB_PATH) as db:
        assert db.execute("SELECT count(*) FROM feedback").fetchone()[0] == 1
    payload["agree"] = False
    assert client.post("/api/feedback", json=payload).status_code == 422


def test_private_files_are_not_served(client):
    for path in ('/data/mera.sqlite3', '/server/app.py', '/server/products_seed.json', '/README.md', '/.env', '/.gitignore'):
        assert client.get(path).status_code == 404, path
    assert client.get('/planner.html').status_code == 200
    assert client.get('/js/planner.js').status_code == 200


def checkout_data():
    return dict(delivery_date=str(date.today()+timedelta(days=2)),floor=1,elevator=True,assembly=False,request_id="a821ee20-44b2-41e7-85d2-763515b93365",
                customer="Учебный покупатель", phone="+7 (900) 000-00-00",
                email="test@example.com", address="Тестовая улица, 1",
                items=[dict(product_id=22, quantity=1)], expected_total=17890)


def test_guest_order_and_invalid_checkout(client):
    data = checkout_data()
    for bad in [dict(items=[]),dict(items=data["items"]*2),dict(phone="12345678901"),
                dict(items=[dict(product_id=999,quantity=1)]),dict(address="      ")]:
        assert client.post("/api/orders",json={**data,**bad}).status_code == 422
    assert client.post("/api/orders",json={**data,"expected_total":1}).status_code == 409
    assert client.get("/api/orders").status_code == 401
    result = client.post("/api/orders",json=data)
    assert result.status_code == 201 and result.json()["total"] == 17890
    assert client.post("/api/orders",json=data).json() == result.json()
    assert client.post("/api/orders",json={**data,"customer":"Другой"}).status_code == 409
    with sqlite3.connect(server.DB_PATH) as db:
        assert db.execute("select user_id,delivery,phone from orders").fetchall() == [(None,1990,"+79000000000")]
        assert db.execute("select price,quantity from order_items").fetchall() == [(15900,1)]


def test_checkout_account_isolation(client):
    token = register(client)
    headers = {"X-CSRF-Token":token}
    data = checkout_data()
    data["items"][0]["quantity"] = 4
    data["expected_total"] = 63600
    assert client.put("/api/cart",json={"items":data["items"]},headers=headers).is_success
    assert client.post("/api/orders",json=data).status_code == 403
    assert client.get("/api/cart").json() == {"22":4}
    assert client.post("/api/orders",json=data,headers=headers).status_code == 201
    assert client.get("/api/cart").json() == {}
    order = client.get("/api/orders").json()[0]
    assert order["delivery"] == 0 and order["total"] == 63600 and order["items"][0]["quantity"] == 4
    client.post("/api/auth/logout",headers=headers)
    register(client,"another@example.com")
    assert client.get("/api/orders").json() == []
    assert client.get("/about.html").status_code == 404

def test_services_favorites_and_privacy(client):
    h={"X-CSRF-Token":register(client)}
    assert client.get("/api/admin/orders").status_code==403
    assert client.put("/api/favorites/22?active=true",headers=h).is_success
    assert client.get("/api/favorites").json()==[22]
    data={**checkout_data(),"floor":4,"elevator":False,"assembly":True,"expected_total":19930}
    assert client.post("/api/orders",json={**data,"delivery_date":"2020-01-01"},headers=h).status_code==422
    assert client.post("/api/orders",json=data,headers=h).is_success
    row=client.get("/api/orders").json()[0]
    assert (row["assembly"],row["lifting"],row["total"])==(1590,450,19930)
    assert client.post("/api/auth/logout",headers=h).is_success
    register(client,"second@example.com")
    assert client.get("/api/favorites").json()==[]
    assert client.post("/api/auth/register",json={"name":"Admin","email":server.ADMIN,"password":"ExamplePass123"}).status_code==409


def test_admin_workflow(client):
    h={"X-CSRF-Token":register(client)}
    assert client.post("/api/orders",json=checkout_data(),headers=h).is_success
    with sqlite3.connect(server.DB_PATH) as db:
        db.execute("update users set email=? where email=?",(server.ADMIN,"tester@example.org"))
    item=client.get("/api/products/22").json()
    del item["id"]
    r=client.post("/api/admin/products",json=item,headers=h)
    assert r.is_success
    item.update(id=r.json()["id"],price=12345)
    assert client.post("/api/admin/products",json=item,headers=h).is_success
    assert client.get("/api/products/"+str(item["id"])).json()["price"]==12345
    oid=client.get("/api/admin/orders").json()[0]["id"]
    assert client.patch(f"/api/admin/orders/{oid}",params={"value":"В пути"},headers=h).is_success
    assert client.get("/api/orders").json()[0]["status"]=="В пути"


def test_interior(client):
    h={"X-CSRF-Token":register(client)}
    door=dict(kind="door",wall="top",width=90,offset=20)
    plan=dict(name="Новая комната",room_width=300,room_length=300,room_height=270,items=[],
              interior=dict(finish="stone",openings=[door]))
    pid=client.post("/api/plans",json=plan,headers=h).json()["id"]
    assert client.get(f"/api/plans/{pid}").json()["interior"]==plan["interior"]
    plan["interior"]["openings"].append(door)
    assert client.post("/api/plans",json=plan,headers=h).status_code==422


def test_quantity_mismatch_and_cancel(client):
    h = {"X-CSRF-Token": register(client)}
    cart = [{"product_id":22,"quantity":3},{"product_id":1,"quantity":1}]
    assert client.put("/api/cart", headers=h, json={"items":cart}).is_success
    result = client.post("/api/orders", headers=h, json=checkout_data()).json()
    assert client.get("/api/cart").json() == {"1":1}
    url = "/api/orders/" + result["number"] + "/cancel"
    assert client.post(url).status_code == 403
    with TestClient(server.app) as other:
        assert other.post(url, headers={"X-CSRF-Token":register(other,"another@example.org")}).status_code == 404
    with sqlite3.connect(server.DB_PATH) as db:
        db.execute("UPDATE orders SET status='В пути'")
    assert client.post(url, headers=h).status_code == 409
    with sqlite3.connect(server.DB_PATH) as db:
        db.execute("UPDATE orders SET status='Принят'")
    assert client.post(url, headers=h).json() == {"status":"Отменён"}
    assert client.post(url, headers=h).status_code == 409
    assert client.get("/api/orders").json()[0]["status"] == "Отменён"


def test_password_change_and_expiry(client):
    login = dict(email="tester@example.org", password="StrongPass123!")
    assert client.post("/api/auth/register",json={**login,"name":"Иван","password":" "*10}).status_code == 422
    register(client)
    with sqlite3.connect(server.DB_PATH) as db:
        db.execute("UPDATE sessions SET expires_at='2000-01-01'")
    h = {"X-CSRF-Token":client.post("/api/auth/login",json=login).json()["csrf_token"]}
    with sqlite3.connect(server.DB_PATH) as db:
        assert db.execute("SELECT count(*) FROM sessions").fetchone()[0] == 1
    with TestClient(server.app) as second:
        assert second.post("/api/auth/login",json=login).is_success
        url = "/api/auth/password"
        data = dict(current_password=login["password"], new_password="NextPassword123")
        assert client.post(url,json=data).status_code == 403
        assert client.post(url,json={**data,"new_password":" "*10},headers=h).status_code == 422
        assert client.post(url,json={**data,"current_password":"wrong"},headers=h).status_code == 403
        assert client.post(url,json=data,headers=h).is_success
        assert second.get("/api/auth/me").status_code == 401
        assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/login",json=login).status_code == 401
    assert client.post("/api/auth/login",json={**login,"password":data["new_password"]}).is_success


@pytest.mark.parametrize("mode", ["match", "email", "browser", "expired"])
def test_guest_registration(client,mode):
    order = client.post("/api/orders",json=checkout_data()).json()
    if mode == "browser":
        client.cookies.clear()
    if mode == "expired":
        with sqlite3.connect(server.DB_PATH) as db:
            db.execute("UPDATE guest_claims SET expires_at='2000-01-01'")
    register(client,"other@example.org" if mode=="email" else "TEST@example.com")
    numbers = [o["number"] for o in client.get("/api/orders").json()]
    assert numbers == ([order["number"]] if mode=="match" else [])


def test_server_filters(client):
    item = client.get("/api/products/1").json()
    p = dict(q="ОСЛО диван",category=item["category"],min_price=item["price"],
             max_price=item["price"],max_width=item["width"])
    assert item in client.get("/api/products",params=p).json()
    for field,value in [("category","beds"),("max_width",item["width"]-1),("q","несуществующий")]:
        assert client.get("/api/products",params={**p,field:value}).json()==[]
    assert client.get("/api/products?min_price=10&max_price=1").status_code == 422


@pytest.mark.parametrize("wall",["left","right","top","bottom"])
def test_blocked_opening(client,wall):
    h = {"X-CSRF-Token":register(client)}
    p = client.get("/api/products/22").json()
    x = 40-(p["width"]+24)//25 if wall=="right" else 0
    y = 40-(p["depth"]+24)//25 if wall=="bottom" else 0
    item = dict(x=x,y=y,product_id=22)
    op = dict(kind="door",wall=wall,offset=24,width=50)
    plan = dict(name="План",room_width=1000,room_length=1000,room_height=300,
                items=[item],interior=dict(openings=[op]))
    for kind in ("door","window"):
        op["kind"] = kind
        res = client.post("/api/plans",headers=h,json=plan)
        assert res.status_code == 422 and "проём" in res.json()["detail"]
    item.update(x=5,y=5)
    assert client.post("/api/plans",headers=h,json=plan).status_code == 201


def test_feedback_admin(client):
    url = "/api/admin/feedback"
    assert client.get(url).status_code == 401
    data = dict(name="Иван",phone="+79000000000",topic="Вопрос",message="Нужна консультация",agree=True)
    assert client.post("/api/feedback",json=data).status_code == 201
    register(client)
    assert client.get(url).status_code == 403
    with sqlite3.connect(server.DB_PATH) as db:
        db.execute("UPDATE users SET email=?",(server.ADMIN,))
    assert client.get(url).json()[0]["message"] == data["message"]
