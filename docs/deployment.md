# Публикация магазина «МЕРА» на хостинге (ПР №4)

## 1. Выберите сервер

Требуется Linux VPS с Docker Engine и Docker Compose Plugin, доступным из интернета публичным IP и доменом. Оптимально Ubuntu 24.04 LTS / Debian 12. Публичный адрес нужен для обязательного HTTPS, а домашний компьютер за CGNAT без внешней прокси/туннеля напрямую не подойдёт. На сервере должны быть открыты TCP 80 и 443 (и желательно UDP 443 для HTTP/3). Не публикуйте порт 8000 в production.

## 2. DNS

Создайте DNS-запись `A` (и `AAAA` при наличии IPv6), указывающую на адрес сервера, и дождитесь обновления DNS. В `.env` запишите **настоящие** `DOMAIN` и `ACME_EMAIL` (никаких URL-схем `https://` в DOMAIN).

## 3. Развёртывание

Передайте папку проекта на VPS с помощью Git (НЕ переносите свою локальную БД, если это не сознательная миграция).

```bash
cp .env.example .env
# Замените в .env DOMAIN и ACME_EMAIL на реальные значения
# Убедитесь, что у каталога проекта доступ на запись на локальную машину,
# а для Docker всё выполняется с доступом к socket docker.
docker compose -f compose.prod.yaml config
# Не показывайте содержимое .env в отчете!
docker compose -f compose.prod.yaml up -d --build
docker compose -f compose.prod.yaml ps
docker compose -f compose.prod.yaml logs --tail=100 caddy
curl -I https://YOUR_DOMAIN/index.html
curl -f https://YOUR_DOMAIN/api/health
```

Caddy после корректного DNS/портов автоматически выдаст сертификат Let's Encrypt/ZeroSSL. Если сертификат не получен, проверьте DNS, firewall, прокси у провайдера и логи Caddy. Только после проверки URL добавляйте адрес в README и итоговый отчёт.

## 4. Тестовый аккаунт для преподавателя

Для проверки можно зарегистрировать аккаунт через веб-страницу `account.html` на опубликованном сайте; затем сохранить план. Альтернативно создать его из контейнера, передав email/пароль через переменные окружения без записи в репозиторий:

```bash
docker compose -f compose.prod.yaml exec -e DEMO_EMAIL='teacher@example.org' -e DEMO_NAME='Демонстрация' -e DEMO_PASSWORD='ЗАМЕНИТЕ_НА_СИЛЬНЫЙ_ПАРОЛЬ' web python -m scripts.create_test_user
```

В примере только шаблон! Для реального теста укажите отдельный пароль и не записывайте его в README или публичный репозиторий. Данные для входа передайте преподавателю отдельно.

## 5. Обновления и резервное копирование

SQLite живёт в Docker named volume `mera_data`. Перед обновлениями копируйте БД в безопасное место с соблюдением целостности (лучше через встроенный SQLite backup API, а не копированием работающего файла); при полном переносе сервера переносите сам volume или SQLite backup. Пересборка образа `docker compose -f compose.prod.yaml up -d --build` не удаляет данные volume, но `docker compose down -v` удалит их — не используйте `-v` без резервной копии.

## Проверка безопасности

- Убедитесь, что `https://YOUR_DOMAIN/data/mera.sqlite3`, `https://YOUR_DOMAIN/.env`, `https://YOUR_DOMAIN/server/app.py` возвращают **404**.
- Проверьте, что cookie `mera_session` содержит `Secure`, `HttpOnly`, `SameSite=Lax`.
- Оставьте открытым только HTTPS/HTTP и SSH, ограничьте SSH.
- Не загружайте реальные пароли, токены, адреса БД или копии SQLite в GitHub и в отчёт.
