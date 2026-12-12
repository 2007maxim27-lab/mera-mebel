# PR4 - production image, non-root process; SQLite lives in a writable volume.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DB_PATH=/app/data/mera.sqlite3 \
    COOKIE_SECURE=false
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --disable-pip-version-check -r requirements.txt \
    && groupadd --gid 10001 mera \
    && useradd --uid 10001 --gid mera --no-create-home --shell /usr/sbin/nologin mera
ADD mera.tar.gz /app/
ENV COOKIE_SECURE=true
RUN mkdir -p /app/data && chown -R mera:mera /app
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=3).read()" || exit 1
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8000"]
