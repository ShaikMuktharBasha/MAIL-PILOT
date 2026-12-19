"""Copy a quiesced MailPilot PostgreSQL database to a dedicated Neon database."""

import hashlib
import os

import psycopg
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy.engine import make_url

from . import models
from .config import settings
from .db import Base


def connect(url):
    dsn = make_url(url).set(drivername="postgresql")
    return psycopg.connect(dsn.render_as_string(hide_password=False), connect_timeout=15)


def table_columns(db):
    rows = db.execute("""
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
          AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY c.relname, a.attname
    """).fetchall()
    return rows


def copy_rows(db, table, receive=None):
    columns = sql.SQL(", ").join(sql.Identifier(column.name) for column in table.columns)
    order = sql.SQL(", ").join(
        sql.SQL('{}::text COLLATE "C"').format(sql.Identifier(column.name))
        for column in table.primary_key
    )
    statement = sql.SQL("COPY (SELECT {} FROM {} ORDER BY {}) TO STDOUT").format(
        columns, sql.Identifier("public", table.name), order,
    )
    digest = hashlib.sha256()
    with db.cursor().copy(statement) as stream:
        for block in stream:
            digest.update(block)
            if receive is not None:
                receive.write(block)
    return digest.digest()


def migrate(source_url, target_url):
    with connect(target_url) as destination:
        if destination.execute("SELECT to_regclass('mailpilot_migration.completed')").fetchone()[0]:
            print("MailPilot database copy has already completed.")
            return
    command.upgrade(Config("alembic.ini"), "head")

    tables = Base.metadata.sorted_tables
    with connect(source_url) as source, connect(target_url) as destination:
        source.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        if source.execute("SELECT pg_database_size(current_database())").fetchone()[0] > 1_000_000_000:
            raise ValueError("Source size exceeds the migration storage budget")
        source_columns = table_columns(source)
        if source_columns != table_columns(destination) or {r[0] for r in source_columns} != {
            "alembic_version", *(table.name for table in tables)
        }:
            raise ValueError("Source and destination table definitions do not match")
        version = "SELECT version_num FROM public.alembic_version ORDER BY version_num"
        if source.execute(version).fetchall() != destination.execute(version).fetchall():
            raise ValueError("Source and destination migration revisions do not match")

        for table in tables:
            name = sql.Identifier("public", table.name)
            if destination.execute(sql.SQL("SELECT 1 FROM {} LIMIT 1").format(name)).fetchone():
                raise ValueError("Migration destination contains existing application data")
            columns = sql.SQL(", ").join(sql.Identifier(column.name) for column in table.columns)
            with destination.cursor().copy(sql.SQL("COPY {} ({}) FROM STDIN").format(name, columns)) as writer:
                expected = copy_rows(source, table, receive=writer)
            if copy_rows(destination, table) != expected:
                raise ValueError("Source and destination data verification failed")
        destination.execute("CREATE SCHEMA mailpilot_migration")
        destination.execute("CREATE TABLE mailpilot_migration.completed (copied_at timestamptz NOT NULL DEFAULT now())")
        destination.execute("INSERT INTO mailpilot_migration.completed DEFAULT VALUES")
    print(f"MailPilot database copy committed and verified across {len(tables)} tables.")


if __name__ == "__main__":
    try:
        source_url = os.environ["MIGRATION_SOURCE_DATABASE_URL"]
        target_url = settings().database_url
        source_host = make_url(source_url).host
        target_host = make_url(target_url).host or ""
        if not source_host or not target_host.endswith(".neon.tech") or source_host == target_host:
            raise ValueError("Expected distinct source and Neon destination servers")
        migrate(source_url, target_url)
    except ValueError as exc:
        raise SystemExit(f"Database migration stopped: {exc}") from None
    except Exception as exc:
        raise SystemExit(f"Database migration stopped: {type(exc).__name__} ({getattr(exc, 'sqlstate', None)})") from None
