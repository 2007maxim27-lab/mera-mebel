"""PostgreSQL implementation of the small DB-API subset used in app.py."""
import sqlite3
import psycopg
from psycopg.rows import dict_row


class Postgres:
    def __init__(self, uri):
        self.conn = psycopg.connect(uri, row_factory=dict_row, connect_timeout=12)

    def close(self):
        self.conn.close()

    def commit(self):
        self.conn.commit()

    def __enter__(self):
        return self

    def __exit__(self, typ, value, trace):
        if typ:
            self.conn.rollback()
        else:
            self.commit()

    def executescript(self, sql):
        sql = sql.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
        sql = sql.replace("COLLATE NOCASE", "").replace("DEFAULT CURRENT_TIMESTAMP",
              "DEFAULT (to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS'))")
        self.conn.execute(sql)

    def execute(self, sql, params=()):
        if sql == "BEGIN IMMEDIATE":
            return self.conn.execute("LOCK TABLE orders IN SHARE ROW EXCLUSIVE MODE")
        try:
            return self.conn.execute(sql.replace("?", "%s"), params)
        except psycopg.errors.UniqueViolation as exc:
            raise sqlite3.IntegrityError("duplicate") from exc

    def executemany(self, sql, rows):
        with self.conn.cursor() as c:
            c.executemany(sql.replace("?", "%s"), rows)
