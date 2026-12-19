# МЕРА — учебный магазин мебели

Вариант № 6. Проверка того, помещается ли мебель в заданные размеры комнаты.

[Сайт](https://mera-mebel.onrender.com/) · [API](https://mera-mebel.onrender.com/docs)

Каталог из 28 моделей, поиск по цвету, названию и материалу, галереи, избранное, корзина и заказы. Конструктор сохраняет планы с проёмами и покрытием пола, экспортирует PNG. Оплата при получении моделируется. Используйте вымышленные данные.

## Запуск

Исходники лежат в корне. Для запуска из чистого каталога выполните

    git clone https://github.com/2007maxim27-lab/mera-mebel.git
    cd mera-mebel

На Windows запустите start_windows.bat. Для ручного запуска установите Python 3.12, создайте виртуальное окружение, активируйте его и выполните следующие команды.

    python -m pip install -r requirements.txt
    python -m uvicorn server.app:app --host 127.0.0.1 --port 8000

Откройте http://127.0.0.1:8000/ и создайте свою тестовую учётную запись в кабинете. Для демонстрации сохраните план и оформите пробный заказ. Не вводите настоящие платёжные или контактные данные.

## Docker и данные

В корне запустите docker compose up --build. Dockerfile копирует дерево проекта и включает Secure для cookie. Локальный compose.yaml отключает Secure для HTTP на 127.0.0.1. Приложение слушает порт 8000. Проверка состояния — GET /api/health.

Без DATABASE_URL используется SQLite (DB_PATH, по умолчанию data/mera.sqlite3). При заданном DATABASE_URL используется PostgreSQL. На чистой базе схема создаётся автоматически. Перед сменой конфигурации сделайте резервную копию, автоматического переноса между СУБД нет. Пароли, приватные настройки и локальная база не входят в архив.

Менеджер доступен только при настройке ADMIN_HASH (хеш Argon2id пароля служебной записи manager@example.com). Для локальной SQLite можно сохранить хеш в data/admin.hash. Открывайте /admin.html после входа в кабинет.

## Структура

- server/app.py — FastAPI, схема, проверка данных и прав доступа.
- server/postgres.py — адаптер PostgreSQL.
- server/products_seed.json — начальный каталог.
- js, css, img — интерфейс и иллюстрации, включая сгенерированные варианты интерьеров.
- tests — проверки API и разметки.

Таблицы users и sessions отвечают за вход. cart_items и favorites связывают пользователей с products. plans и interiors хранят размеры, расстановку, проёмы и пол. orders, order_items и order_services фиксируют получателя, товары, цены и услуги. feedback хранит обращения. guest_claims хранит хеш временного подтверждения гостевого заказа. При регистрации с той же почтой в том же браузере в течение семи дней заказ появится в кабинете.

## Возможности API 5

- В кабинете можно отменить свой заказ в статусе «Принят». Смена пароля завершает все сеансы. ADMIN_HASH задаёт начальный пароль менеджера и не перезаписывает обновлённый при старте.
- Менеджер читает обращения на вкладке «Обращения». Пользовательские тексты выводятся как обычный текст.
- Каталог поддерживает GET /api/products?q=диван&category=sofas&min_price=1000&max_price=90000&max_width=300. Поиск по словам работает без учёта регистра и различия е/ё.
- Конструктор резервирует крайние клетки вдоль проёмов, в том числе частично задетые. Шаг 25 см. Зона поворота двери и проходы не моделируются.
- [Расчёт услуг и клеток](js/calculations.js) используется в корзине и конструкторе. [Примеры](tests/calculations.cjs) запускаются командой node tests/calculations.cjs.

## Проверка

В отдельном окружении без DATABASE_URL выполните python -m pip install -r requirements-dev.txt и python -m pytest -q. Тесты используют временную SQLite.


## Проверка практических работ

[Техническое задание и макет](docs/tz.md) · [Схемы API](https://mera-mebel.onrender.com/docs)

Для тестового аккаунта откройте «Кабинет», укажите вымышленное имя, свободную почту вида demo123@example.org и собственный пароль длиной от 10 символов. Общие пароли не публикуются. Альтернативный способ создать отдельную запись в локальной SQLite из PowerShell после установки зависимостей

    $env:DEMO_NAME = 'Демонстрация'
    $env:DEMO_EMAIL = 'demo123@example.org'
    $env:DEMO_PASSWORD = [guid]::NewGuid().ToString()
    python -m scripts.create_test_user
    $env:DEMO_PASSWORD
    Remove-Item Env:DEMO_PASSWORD

Сохраните выведенный пароль у себя. Скрипт не меняет существующую запись. Войдите с этими данными, добавьте мебель, сохраните план, оформите заказ и проверьте историю. Для проверки гостевого заказа нужна новая регистрация с той же почтой на том же устройстве.

## Схема данных

Поля сгруппированы по типам SQLite. Размеры заданы в сантиметрах, суммы в рублях, логические флаги представлены числами 0 и 1. Даты хранятся текстом. В PostgreSQL для автоматически назначаемых идентификаторов используется SERIAL.

| Таблица | INTEGER | TEXT | Первичный ключ | Внешние ключи |
| --- | --- | --- | --- | --- |
| cart_items | user_id, product_id, quantity | — | user_id, product_id | product_id → products.id, user_id → users.id |
| favorites | user_id, product_id | — | user_id, product_id | product_id → products.id, user_id → users.id |
| feedback | id | name, phone, email, topic, message, created_at | id | — |
| guest_claims | order_id | token_hash, expires_at | order_id | order_id → orders.id |
| interiors | plan_id | settings | plan_id | plan_id → plans.id |
| order_items | order_id, product_id, price, quantity | name | order_id, product_id | product_id → products.id, order_id → orders.id |
| order_services | order_id, floor, elevator, lifting, assembly | delivery_date | order_id | order_id → orders.id |
| orders | id, user_id, subtotal, delivery, total | number, request_id, fingerprint, customer, phone, email, address, comment, payment, status, created_at | id | user_id → users.id |
| plans | id, user_id, room_width, room_length, room_height | name, items_json, created_at | id | user_id → users.id |
| products | id, price, width, depth, height, warranty | name, category, material, color, country, image, alt, description | id | — |
| sessions | id, user_id | token_hash, csrf_token, expires_at | id | user_id → users.id |
| users | id | name, email, password_hash, created_at | id | — |
