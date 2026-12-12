"""MERA: FastAPI/SQLite server for the original storefront.

Only placeholder/demo product and contact information is supplied in this educational project.
"""
from __future__ import annotations

from contextlib import asynccontextmanager, closing
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Annotated, Literal

from argon2 import PasswordHasher, exceptions as argon2_errors
from fastapi import Query, Header, Cookie, Depends, FastAPI, HTTPException, Response, status
from fastapi.responses import RedirectResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field, field_validator

PROJECT_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("DB_PATH", str(PROJECT_DIR / "data" / "mera.sqlite3"))).resolve()
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() in {"1", "true", "yes"}
COOKIE_NAME = "mera_session"
SESSION_DAYS = 7
PASSWORD_HASHER = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=2)


PG = os.getenv("DATABASE_URL")
ADMIN = "manager@example.com"


def connect():
    if PG:
        from server.postgres import Postgres
        return Postgres(PG)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA busy_timeout=10000")
    return db


def initialize_db():
    with closing(connect()) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
                email TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                price INTEGER NOT NULL CHECK(price >= 0),
                width INTEGER NOT NULL CHECK(width > 0),
                depth INTEGER NOT NULL CHECK(depth > 0),
                height INTEGER NOT NULL CHECK(height > 0),
                material TEXT NOT NULL,
                color TEXT NOT NULL,
                country TEXT NOT NULL,
                warranty INTEGER NOT NULL,
                image TEXT NOT NULL,
                alt TEXT NOT NULL,
                description TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cart_items (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id),
                quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
                PRIMARY KEY(user_id, product_id)
            );
            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                number TEXT NOT NULL UNIQUE,
                request_id TEXT NOT NULL UNIQUE,
                fingerprint TEXT NOT NULL,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                customer TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL,
                address TEXT NOT NULL, comment TEXT NOT NULL,
                payment TEXT NOT NULL DEFAULT 'При получении',
                status TEXT NOT NULL DEFAULT 'Принят',
                subtotal INTEGER NOT NULL, delivery INTEGER NOT NULL, total INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS guest_claims (
                order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
                token_hash TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS claims_token ON guest_claims(token_hash);
            CREATE INDEX IF NOT EXISTS orders_by_user ON orders(user_id,id);
            CREATE TABLE IF NOT EXISTS order_items (
                order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id),
                name TEXT NOT NULL, price INTEGER NOT NULL,
                quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
                PRIMARY KEY(order_id,product_id)
            );
            CREATE TABLE IF NOT EXISTS plans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                room_width INTEGER NOT NULL,
                room_length INTEGER NOT NULL,
                room_height INTEGER NOT NULL,
                items_json TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                token_hash TEXT NOT NULL UNIQUE,
                csrf_token TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feedback (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                email TEXT,
                topic TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS favorites (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id),
                PRIMARY KEY(user_id,product_id)
            );
            CREATE TABLE IF NOT EXISTS interiors (
                plan_id INTEGER PRIMARY KEY REFERENCES plans(id) ON DELETE CASCADE,
                settings TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS order_services (
                order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
                delivery_date TEXT NOT NULL, floor INTEGER NOT NULL, elevator INTEGER NOT NULL,
                lifting INTEGER NOT NULL, assembly INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ix_plans_user ON plans(user_id);
            CREATE INDEX IF NOT EXISTS ix_sessions_expires ON sessions(expires_at);
        """)
        seed = json.loads((PROJECT_DIR / "server" / "products_seed.json").read_text(encoding="utf-8"))
        names = ("id", "name", "category", "price", "width", "depth", "height", "material", "color", "country", "warranty", "image", "alt", "description")
        sql = f"INSERT INTO products ({', '.join(names)}) VALUES ({', '.join('?' for _ in names)})"
        sql += " ON CONFLICT(id) DO NOTHING"
        admin_hash = os.getenv("ADMIN_HASH")
        local = PROJECT_DIR / "data/admin.hash"
        if not admin_hash and not PG and local.exists() and DB_PATH == local.with_name("mera.sqlite3"):
            admin_hash = local.read_text("ascii").strip()
        if admin_hash:
            db.execute("""INSERT INTO users(name,email,password_hash) VALUES(?,?,?)
                       ON CONFLICT(email) DO NOTHING""",
                       ("Администратор", ADMIN, admin_hash))
        db.executemany(sql, [tuple(row[key] for key in names) for row in seed])
        for row in seed:
            if row["id"] in (13, 14, 15):
                db.execute("UPDATE products SET image=? WHERE id=? AND image IN (?,?,?)",
                           (row["image"], row["id"], "img/photos/sofa-oslo.jpg", "img/photos/table-oak.jpg", "img/photos/bed-nordic.jpg"))
        db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_db()
    yield


app = FastAPI(title="МЕРА — API магазина мебели", version="5.0.0", lifespan=lifespan,
              description="Сервис товаров, личного кабинета, корзины и планов расстановки мебели.")


def error(code, message):
    raise HTTPException(status_code=code, detail=message)


def public_user(row):
    return {"admin": row["email"] == ADMIN, "id": row["id"], "name": row["name"], "email": row["email"], "created_at": row["created_at"]}


def token_digest(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def user_session(mera_session: Annotated[str | None, Cookie()] = None):
    if not mera_session:
        error(401, "Необходимо войти в аккаунт")
    with closing(connect()) as db:
        row = db.execute("""SELECT users.id, users.name, users.email, users.created_at,
                           sessions.csrf_token FROM sessions JOIN users ON users.id = sessions.user_id
                           WHERE sessions.token_hash = ? AND sessions.expires_at > ?""",
                         (token_digest(mera_session), datetime.now(timezone.utc).isoformat())).fetchone()
    if not row:
        error(401, "Сессия истекла. Войдите ещё раз")
    return dict(row)


def csrf_check(user=Depends(user_session), x_csrf_token: Annotated[str | None, __import__('fastapi').Header()] = None):
    if not x_csrf_token or not hmac.compare_digest(x_csrf_token, user["csrf_token"]):
        error(403, "Недействительный CSRF-токен")
    return user


def nonblank_password(value):
    if not value.strip():
        raise ValueError("Пароль не может состоять из пробелов")
    return value


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=10, max_length=128)
    check_password = field_validator("new_password")(nonblank_password)


class Registration(BaseModel):
    check_password = field_validator("password")(nonblank_password)
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)

    @field_validator("name")
    @classmethod
    def meaningful_name(cls, value):
        if not value.strip():
            raise ValueError("Введите имя")
        return value.strip()


class Login(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)
    check_password = field_validator("password")(nonblank_password)


def start_session(db, user_id, response):
    now = datetime.now(timezone.utc).isoformat()
    db.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
    db.execute("DELETE FROM guest_claims WHERE expires_at <= ?", (now,))
    token = secrets.token_urlsafe(40)
    csrf_token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat()
    db.execute("INSERT INTO sessions(user_id,token_hash,csrf_token,expires_at) VALUES (?,?,?,?)",
               (user_id, token_digest(token), csrf_token, expires))
    response.set_cookie(COOKIE_NAME, token, max_age=SESSION_DAYS * 86400,
                        httponly=True, secure=COOKIE_SECURE, samesite="lax", path="/")
    user = db.execute("SELECT id,name,email,created_at FROM users WHERE id=?", (user_id,)).fetchone()
    return {"user": public_user(user), "csrf_token": csrf_token}


@app.post("/api/auth/register", status_code=201, tags=["Аккаунт"])
def register(data: Registration, response: Response,
             mera_guest: Annotated[str | None, Cookie()] = None):
    if str(data.email).lower() == ADMIN:
        error(409, "Служебный адрес")
    with closing(connect()) as db:
        try:
            hashed = PASSWORD_HASHER.hash(data.password)
            cursor = db.execute("INSERT INTO users(name,email,password_hash) VALUES (?,?,?) RETURNING id",
                                (data.name, str(data.email).lower(), hashed))
            uid = cursor.fetchone()["id"]
            result = start_session(db, uid, response)
            if mera_guest:
                claims = db.execute("""SELECT o.id,o.email FROM orders o
                    JOIN guest_claims c ON c.order_id=o.id
                    WHERE o.user_id IS NULL AND c.token_hash=? AND c.expires_at>?""",
                    (token_digest(mera_guest), datetime.now(timezone.utc).isoformat())).fetchall()
                for claim in claims:
                    if claim["email"].lower() == str(data.email).lower():
                        db.execute("UPDATE orders SET user_id=? WHERE id=? AND user_id IS NULL",
                                   (uid, claim["id"]))
                        db.execute("DELETE FROM guest_claims WHERE order_id=?", (claim["id"],))
            db.commit()
            return result
        except sqlite3.IntegrityError:
            error(409, "Пользователь с таким email уже существует")


@app.post("/api/auth/login", tags=["Аккаунт"])
def login(data: Login, response: Response):
    with closing(connect()) as db:
        user = db.execute("SELECT * FROM users WHERE email=?", (str(data.email).lower(),)).fetchone()
        try:
            if not user or not PASSWORD_HASHER.verify(user["password_hash"], data.password):
                error(401, "Неверный email или пароль")
        except (argon2_errors.VerifyMismatchError, argon2_errors.VerificationError):
            error(401, "Неверный email или пароль")
        # Serialize login with concurrent password changes.
        if not db.execute("UPDATE users SET password_hash=password_hash WHERE id=? AND password_hash=?",
                          (user["id"], user["password_hash"])).rowcount:
            error(401, "Пароль изменился. Повторите вход")
        result = start_session(db, user["id"], response)
        db.commit()
        return result


@app.post("/api/auth/password", tags=["Аккаунт"])
def change_password(data: PasswordChange, response: Response, user=Depends(csrf_check)):
    with closing(connect()) as db, db:
        old = db.execute("SELECT password_hash FROM users WHERE id=?", (user["id"],)).fetchone()
        try:
            PASSWORD_HASHER.verify(old["password_hash"], data.current_password)
        except argon2_errors.VerificationError:
            error(403, "Неверный текущий пароль")
        if data.new_password == data.current_password:
            error(422, "Выберите другой пароль")
        if not db.execute("UPDATE users SET password_hash=? WHERE id=? AND password_hash=?",
                          (PASSWORD_HASHER.hash(data.new_password), user["id"], old["password_hash"])).rowcount:
            error(409, "Пароль уже изменён. Войдите снова")
        db.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@app.get("/api/auth/me", tags=["Аккаунт"])
def me(user=Depends(user_session)):
    return {"user": public_user(user), "csrf_token": user["csrf_token"]}


@app.post("/api/auth/logout", tags=["Аккаунт"])
def logout(response: Response, user=Depends(csrf_check), mera_session: Annotated[str | None, Cookie()] = None):
    with closing(connect()) as db:
        db.execute("DELETE FROM sessions WHERE token_hash=? AND user_id=?", (token_digest(mera_session), user["id"]))
        db.commit()
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@app.get("/api/products", tags=["Каталог"])
def products(q: str = Query("", max_length=150), category: str = "",
             min_price: int | None = Query(None, ge=0, le=1000000000),
             max_price: int | None = Query(None, ge=0, le=1000000000),
             max_width: int | None = Query(None, ge=1, le=1200)):
    if min_price is not None and max_price is not None and min_price > max_price:
        error(422, "Максимальная цена меньше минимальной")
    filters, params = [], []
    for condition, value in (("category=?", category or None), ("price>=?", min_price),
                             ("price<=?", max_price), ("width<=?", max_width)):
        if value is not None:
            filters.append(condition)
            params.append(value)
    sql = "SELECT * FROM products" + (" WHERE " + " AND ".join(filters) if filters else "")
    with closing(connect()) as db:
        rows = [dict(row) for row in db.execute(sql + " ORDER BY id", tuple(params))]
    # SQLite LOWER lacks Cyrillic case folding, normalize in Python for both DBs.
    categories = {"sofas": "диваны", "tables": "столы", "beds": "кровати",
                  "armchairs": "кресла", "storage": "шкафы и хранение"}
    def normalize(text):
        return text.casefold().replace("ё", "е")
    words = normalize(q).split()
    def matches(row):
        text = normalize(" ".join((row["name"], row["material"], row["color"],
                                   categories.get(row["category"], ""))))
        return all(word in text for word in words)
    return [row for row in rows if matches(row)]


@app.get("/api/products/{product_id}", tags=["Каталог"])
def product(product_id: int):
    with closing(connect()) as db:
        row = db.execute("SELECT * FROM products WHERE id=?", (product_id,)).fetchone()
    if not row:
        error(404, "Товар не найден")
    return dict(row)


@app.get("/api/cart", tags=["Корзина"])
def get_cart(user=Depends(user_session)):
    with closing(connect()) as db:
        return {str(row["product_id"]): row["quantity"] for row in db.execute(
            "SELECT product_id,quantity FROM cart_items WHERE user_id=?", (user["id"],))}


class CartItem(BaseModel):
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=1, le=20)


class CartUpdate(BaseModel):
    items: list[CartItem] = Field(max_length=100)


@app.put("/api/cart", tags=["Корзина"])
def update_cart(payload: CartUpdate, user=Depends(csrf_check)):
    ids = [item.product_id for item in payload.items]
    if len(ids) != len(set(ids)):
        error(422, "В корзине повторяются товары")
    with closing(connect()) as db:
        if ids:
            present = {row["id"] for row in db.execute(
                f"SELECT id FROM products WHERE id IN ({','.join('?' for _ in ids)})", ids)}
            if present != set(ids):
                error(404, "В корзине есть неизвестный товар")
        db.execute("DELETE FROM cart_items WHERE user_id=?", (user["id"],))
        db.executemany("INSERT INTO cart_items(user_id,product_id,quantity) VALUES (?,?,?)",
                       [(user["id"], item.product_id, item.quantity) for item in payload.items])
        db.commit()
    return {"ok": True}


class PlanItem(BaseModel):
    product_id: int = Field(ge=1)
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    rotated: bool = False
    reversed: bool = False


class Opening(BaseModel):
    kind: Literal["door","window"]
    wall: Literal["top","right","bottom","left"]
    offset: int = Field(ge=0,le=1200)
    width: int = Field(ge=50,le=300)


class Interior(BaseModel):
    finish: Literal["oak","stone","walnut"] = "oak"
    openings: list[Opening] = Field(default_factory=list,max_length=20)


class PlanInput(BaseModel):
    interior: Interior = Field(default_factory=Interior)
    name: str = Field(min_length=2, max_length=80)
    room_width: int = Field(ge=150, le=1200)
    room_length: int = Field(ge=150, le=1200)
    room_height: int = Field(ge=200, le=500)
    items: list[PlanItem] = Field(max_length=50)


def validate_plan(db, plan):
    """Check 25 cm grid occupancy; dimensions and wall bounds are server-verified."""
    for i, op in enumerate(plan.interior.openings):
        span = plan.room_width if op.wall in ("top","bottom") else plan.room_length
        if op.offset + op.width > span or any(
            prev.wall == op.wall and prev.offset < op.offset + op.width and op.offset < prev.offset + prev.width
            for prev in plan.interior.openings[:i]):
            error(422, "Проверьте положение проёмов")
    blocked = set()
    cols, rows = plan.room_width // 25, plan.room_length // 25
    for op in plan.interior.openings:
        horizontal = op.wall in ("top", "bottom")
        limit = cols if horizontal else rows
        for n in range(op.offset // 25, min(limit, (op.offset + op.width + 24) // 25)):
            blocked.add((n, 0 if op.wall == "top" else rows - 1) if horizontal
                        else (0 if op.wall == "left" else cols - 1, n))
    occupied = set()
    for item in plan.items:
        product = db.execute("SELECT width,depth,height FROM products WHERE id=?", (item.product_id,)).fetchone()
        if not product:
            error(404, f"Товар {item.product_id} не найден")
        if product["height"] > plan.room_height:
            error(422, "Высота мебели превышает высоту потолка")
        width = product["depth"] if item.rotated else product["width"]
        depth = product["width"] if item.rotated else product["depth"]
        cells_w = (width + 24) // 25
        cells_h = (depth + 24) // 25
        max_x = plan.room_width // 25
        max_y = plan.room_length // 25
        if item.x + cells_w > max_x or item.y + cells_h > max_y:
            error(422, "Мебель выходит за пределы комнаты")
        for xx in range(item.x, item.x + cells_w):
            for yy in range(item.y, item.y + cells_h):
                if (xx, yy) in blocked:
                    error(422, "Мебель перекрывает дверной или оконный проём")
                if (xx, yy) in occupied:
                    error(422, "Мебель пересекается на плане")
                occupied.add((xx, yy))


@app.get("/api/plans", tags=["Планировщик"])
def list_plans(user=Depends(user_session)):
    with closing(connect()) as db:
        rows = db.execute("SELECT id,name,room_width,room_length,created_at FROM plans WHERE user_id=? ORDER BY id DESC",
                          (user["id"],)).fetchall()
        return [dict(row) for row in rows]


@app.post("/api/plans", status_code=201, tags=["Планировщик"])
def save_plan(data: PlanInput, user=Depends(csrf_check)):
    with closing(connect()) as db:
        validate_plan(db, data)
        c = db.execute("INSERT INTO plans(user_id,name,room_width,room_length,room_height,items_json) VALUES (?,?,?,?,?,?) RETURNING id",
                       (user["id"], data.name.strip(), data.room_width, data.room_length,
                        data.room_height, json.dumps([item.model_dump() for item in data.items], ensure_ascii=False)))
        pid = c.fetchone()["id"]
        db.execute("INSERT INTO interiors VALUES (?,?)",(pid,data.interior.model_dump_json()))
        db.commit()
        return {"id": pid, "message": "План сохранён"}


@app.get("/api/plans/{plan_id}", tags=["Планировщик"])
def get_plan(plan_id: int, user=Depends(user_session)):
    with closing(connect()) as db:
        row = db.execute("SELECT * FROM plans WHERE id=? AND user_id=?", (plan_id, user["id"])).fetchone()
    if not row:
        error(404, "План не найден")
    result = dict(row)
    with closing(connect()) as db:
        setting = db.execute("SELECT settings FROM interiors WHERE plan_id=?", (plan_id,)).fetchone()
        result["interior"] = json.loads(setting["settings"]) if setting else Interior().model_dump()
    result["items"] = json.loads(result.pop("items_json"))
    return result


@app.delete("/api/plans/{plan_id}", tags=["Планировщик"])
def delete_plan(plan_id: int, user=Depends(csrf_check)):
    with closing(connect()) as db:
        c = db.execute("DELETE FROM plans WHERE id=? AND user_id=?", (plan_id, user["id"]))
        db.commit()
    if not c.rowcount:
        error(404, "План не найден")
    return {"ok": True}


class Checkout(BaseModel):
    delivery_date: date
    floor: int = Field(ge=1,le=50)
    elevator: bool
    assembly: bool
    request_id: str = Field(pattern=r"^[a-f0-9-]{36}$")
    customer: str = Field(min_length=2, max_length=80)
    phone: str = Field(min_length=10, max_length=30)
    email: EmailStr
    address: str = Field(min_length=5, max_length=250)
    comment: str = Field(default="", max_length=500)
    items: list[CartItem] = Field(min_length=1, max_length=100)
    expected_total: int = Field(gt=0)

    @field_validator("customer", "address", "comment", mode="before")
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value


@app.post("/api/orders", status_code=201, tags=["Заказы"])
def order(data: Checkout, response: Response, mera_guest: Annotated[str | None, Cookie()] = None,
          mera_session: Annotated[str | None, Cookie()] = None,
          x_csrf_token: Annotated[str | None, Header()] = None):
    uid = csrf_check(user_session(mera_session), x_csrf_token)["id"] if mera_session else None
    digits = re.sub(r"[^0-9]", "", data.phone)
    if not re.fullmatch(r"[+0-9 ()-]+", data.phone) or not re.fullmatch(r"[78][0-9]{10}", digits):
        error(422, "Укажите российский номер из 11 цифр, начиная с +7 или 8")
    quantities = {i.product_id: i.quantity for i in data.items}
    if len(quantities) != len(data.items):
        error(422, "Повторяющиеся позиции заказа")
    fingerprint = hashlib.sha256(f"{uid}:{data.model_dump_json()}".encode()).hexdigest()
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        previous = db.execute("SELECT number,total,fingerprint FROM orders WHERE request_id=?", (data.request_id,)).fetchone()
        if previous:
            if previous["fingerprint"] != fingerprint:
                error(409, "Данные изменились. Откройте оформление заново.")
            return {"number": previous["number"], "total": previous["total"]}
        lines = []
        for pid, qty in quantities.items():
            row = db.execute("SELECT name,price FROM products WHERE id=?", (pid,)).fetchone()
            if not row:
                error(422, "Товар недоступен. Обновите корзину.")
            lines.append((pid, row["name"], row["price"], qty))
        subtotal = sum(price * qty for _, _, price, qty in lines)
        delivery = 0 if subtotal >= 50000 else 1990
        today = datetime.now(timezone(timedelta(hours=3))).date()
        if not 1 <= (data.delivery_date-today).days <= 30:
            error(422,"Доставка доступна с завтрашнего дня на 30 дней вперёд")
        lifting = 0 if data.elevator else (data.floor-1)*150
        assembly = sum(max(1500,(price+5)//10)*qty for _,_,price,qty in lines) if data.assembly else 0
        total = subtotal + delivery + lifting + assembly
        if total != data.expected_total:
            error(409, "Стоимость изменилась. Обновите корзину и проверьте итог.")
        number = "MR-" + secrets.token_hex(5).upper()
        key = db.execute("""INSERT INTO orders
            (number,request_id,fingerprint,user_id,customer,phone,email,address,comment,subtotal,delivery,total)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id""",
            (number,data.request_id,fingerprint,uid,data.customer,"+7"+digits[1:],str(data.email),
             data.address,data.comment,subtotal,delivery,total)).fetchone()["id"]
        db.execute("INSERT INTO order_services VALUES (?,?,?,?,?,?)",
                   (key,data.delivery_date.isoformat(),data.floor,int(data.elevator),lifting,assembly))
        db.executemany("INSERT INTO order_items(order_id,product_id,name,price,quantity) VALUES(?,?,?,?,?)",
                       [(key,*line) for line in lines])
        if uid:
            db.executemany("DELETE FROM cart_items WHERE user_id=? AND product_id=?",
                           [(uid, pid) for pid in quantities])
        else:
            token = mera_guest or secrets.token_urlsafe(32)
            expires = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
            db.execute("INSERT INTO guest_claims VALUES (?,?,?)", (key, token_digest(token), expires))
            response.set_cookie("mera_guest", token, max_age=7*86400, httponly=True,
                                secure=COOKIE_SECURE, samesite="lax", path="/")
    return {"number": number, "total": total}


@app.post("/api/orders/{number}/cancel", tags=["Заказы"])
def cancel_order(number: str, user=Depends(csrf_check)):
    with closing(connect()) as db, db:
        changed = db.execute("""UPDATE orders SET status='Отменён'
                              WHERE number=? AND user_id=? AND status='Принят'""",
                             (number, user["id"])).rowcount
        if not changed:
            if not db.execute("SELECT 1 FROM orders WHERE number=? AND user_id=?",
                              (number, user["id"])).fetchone():
                error(404, "Заказ не найден")
            error(409, "Отменить можно только заказ в статусе «Принят»")
    return {"status": "Отменён"}


@app.get("/api/orders", tags=["Заказы"])
def my_orders(user=Depends(user_session)):
    with closing(connect()) as db:
        orders = []
        for row in db.execute("""SELECT id,number,status,created_at,total,delivery,payment FROM orders
                                 WHERE user_id=? ORDER BY id DESC""", (user["id"],)):
            entry = dict(row)
            extra = db.execute("SELECT * FROM order_services WHERE order_id=?", (row["id"],)).fetchone()
            if extra:
                entry.update(dict(extra))
            entry["items"] = [dict(item) for item in db.execute(
                "SELECT name,price,quantity FROM order_items WHERE order_id=?", (entry.pop("id"),))]
            orders.append(entry)
        return orders


@app.get("/api/favorites",tags=["Избранное"])
def favorites(user=Depends(user_session)):
    with closing(connect()) as db:
        return [r["product_id"] for r in db.execute("SELECT product_id FROM favorites WHERE user_id=?", (user["id"],))]


@app.put("/api/favorites/{pid}",tags=["Избранное"])
def favorite(pid:int, active:bool, user=Depends(csrf_check)):
    with closing(connect()) as db, db:
        if not db.execute("SELECT id FROM products WHERE id=?", (pid,)).fetchone():
            error(404,"Нет товара")
        sql = ("INSERT INTO favorites VALUES (?,?) ON CONFLICT DO NOTHING" if active
               else "DELETE FROM favorites WHERE user_id=? AND product_id=?")
        db.execute(sql,(user["id"],pid))
    return {"active":active}


def admin(user=Depends(user_session)):
    if user["email"] != ADMIN:
        error(403,"Доступ только для администратора")
    return user


@app.get("/api/admin/feedback", tags=["Управление"])
def feedback_list(user=Depends(admin)):
    with closing(connect()) as db:
        return [dict(row) for row in db.execute(
            "SELECT id,name,phone,email,topic,message,created_at FROM feedback ORDER BY id DESC")]


@app.get("/api/admin/orders", tags=["Управление"])
def orders_list(user=Depends(admin)):
    with closing(connect()) as db:
        rows = db.execute("""SELECT o.id,number,customer,phone,email,address,comment,status,total,created_at,
          delivery,delivery_date,floor,elevator,lifting,assembly FROM orders o
          LEFT JOIN order_services s ON s.order_id=o.id ORDER BY o.id DESC""").fetchall()
        orders = {r["id"]:{**dict(r),"items":[]} for r in rows}
        for item in db.execute("SELECT order_id,name,quantity,price FROM order_items"):
            if item["order_id"] in orders:
                orders[item["order_id"]]["items"].append(dict(item))
        return list(orders.values())


@app.patch("/api/admin/orders/{oid}",tags=["Управление"])
def set_status(oid:int, value:Literal["Принят","Подтверждён","В пути","Доставлен","Отменён"],
               user=Depends(admin), checked=Depends(csrf_check)):
    with closing(connect()) as db, db:
        if not db.execute("UPDATE orders SET status=? WHERE id=?", (value,oid)).rowcount:
            error(404,"Заказ не найден")
    return {"status":value}


class ProductForm(BaseModel):
    id: int | None = None
    name: str = Field(min_length=2,max_length=90)
    category: Literal["sofas","armchairs","beds","tables","storage"]
    price: int = Field(ge=1,le=10000000)
    width: int = Field(ge=10,le=900)
    depth: int = Field(ge=10,le=900)
    height: int = Field(ge=5,le=500)
    material: str = Field(min_length=2,max_length=120)
    color: str = Field(min_length=2,max_length=80)
    country: str = Field(min_length=2,max_length=80)
    warranty: int = Field(ge=0,le=240)
    description: str = Field(min_length=5,max_length=1500)
    image: str = Field(pattern=r"^img/photos/[A-Za-z0-9_-]+\.jpg$")

    @field_validator("name","material","color","country","description",mode="before")
    @classmethod
    def plain_text(cls,value):
        if isinstance(value,str):
            if "<" in value or ">" in value:
                raise ValueError("Используйте обычный текст")
            return value.strip()
        return value


@app.post("/api/admin/products",tags=["Управление"])
def update_product(data:ProductForm,user=Depends(admin),checked=Depends(csrf_check)):
    if not (PROJECT_DIR/data.image).is_file():
        error(422,"Выберите изображение из каталога")
    fields=data.model_dump(exclude={"id"})
    fields["alt"]=data.name
    with closing(connect()) as db, db:
        if data.id is None:
            if PG:
                db.execute("LOCK TABLE products IN SHARE ROW EXCLUSIVE MODE")
            else:
                db.execute("BEGIN IMMEDIATE")
            pid=db.execute("SELECT COALESCE(MAX(id),0)+1 AS n FROM products").fetchone()["n"]
            db.execute(f"INSERT INTO products (id,{','.join(fields)}) VALUES (?,{','.join('?' for _ in fields)})",
                       (pid,*fields.values()))
        else:
            pid=data.id
            assignments=','.join(f"{k}=?" for k in fields)
            if not db.execute(f"UPDATE products SET {assignments} WHERE id=?",(*fields.values(),pid)).rowcount:
                error(404,"Нет товара")
    return {"id":pid}


class Feedback(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    phone: str = Field(min_length=10, max_length=30)
    email: EmailStr | None = None
    topic: str = Field(min_length=2, max_length=100)
    message: str = Field(min_length=10, max_length=1000)
    agree: bool


@app.post("/api/feedback", status_code=201, tags=["Обратная связь"])
def send_feedback(data: Feedback):
    if not data.agree:
        error(422, "Необходимо согласие на обработку данных")
    if len(re.sub(r"\D", "", data.phone)) != 11:
        error(422, "Неверный номер телефона")
    with closing(connect()) as db:
        db.execute("INSERT INTO feedback(name,phone,email,topic,message) VALUES (?,?,?,?,?)",
                   (data.name, data.phone, str(data.email) if data.email else None, data.topic, data.message))
        db.commit()
    return {"ok": True, "message": "Обращение сохранено"}


@app.get("/api/health", tags=["Служебные"])
def health():
    with closing(connect()) as db:
        db.execute("SELECT 1 FROM products LIMIT 1")
    return {"status":"ok"}


@app.head("/", include_in_schema=False)
@app.get("/", include_in_schema=False)
def index():
    return RedirectResponse("/index.html")


# Whitelist only public pages/assets; never expose DB, .env, Python source, tests or README.
PUBLIC_PAGES = frozenset({
    "index.html", "catalog.html", "product.html", "cart.html", "contacts.html",
    "planner.html", "account.html", "admin.html", "404.html",
})
for asset_dir in ("css", "js", "img"):
    app.mount(f"/{asset_dir}", StaticFiles(directory=PROJECT_DIR / asset_dir), name=f"public-{asset_dir}")


@app.get("/{page_name}", include_in_schema=False)
def public_page(page_name: str):
    if page_name not in PUBLIC_PAGES:
        return FileResponse(PROJECT_DIR / "404.html", status_code=404)
    return FileResponse(PROJECT_DIR / page_name)
