import os
import ssl

from sqlalchemy import create_engine, event, inspect, select, text
from sqlalchemy.engine import URL, Engine, make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from .models import Base, SyncCounter

_SERVERLESS = bool(os.getenv("VERCEL"))

# libpq-style query options that the pure-Python pg8000 driver does not accept as URL params.
_LIBPQ_ONLY_PARAMS = ("sslmode", "channel_binding", "sslrootcert", "options")


def _has_psycopg2() -> bool:
    try:
        import psycopg2  # noqa: F401
    except ImportError:  # not installed, or its compiled module is blocked by policy
        return False
    return True


def _postgres_url(url: URL) -> tuple[URL, dict]:
    """Pick a Postgres driver for a standard libpq URL (as Neon gives it).

    * psycopg2 (preferred): uses libpq, so ?sslmode / ?channel_binding work as-is,
      and each query is one network round trip.
    * pg8000 (fallback): pure Python, for machines whose security policy blocks
      compiled drivers. It needs about 3 round trips per query, so it is slower
      against a distant database. SSL is set up with an SSLContext.
    """
    if _has_psycopg2():
        return url.set(drivername="postgresql+psycopg2"), {"connect_timeout": 15}

    sslmode = url.query.get("sslmode", "prefer")
    url = url.set(drivername="postgresql+pg8000").difference_update_query(_LIBPQ_ONLY_PARAMS)
    connect_args: dict = {"timeout": 15}
    host = url.host or ""
    if sslmode in ("require", "verify-ca", "verify-full") or host.endswith(".neon.tech"):
        # Certificate and hostname are verified (stricter than libpq's 'require').
        connect_args["ssl_context"] = ssl.create_default_context()
    return url, connect_args


def make_engine(url_str: str, **extra) -> Engine:
    url = make_url(url_str)
    backend = url.get_backend_name()

    if backend == "sqlite":
        kwargs: dict = {"connect_args": {"check_same_thread": False}}
        if url_str in ("sqlite://", "sqlite:///:memory:"):
            # One shared connection, so every session sees the same in-memory DB (used by tests).
            kwargs["poolclass"] = StaticPool
        engine = create_engine(url, **kwargs, **extra)

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA busy_timeout=5000")
            cur.close()

        return engine

    if backend == "postgresql":
        url, connect_args = _postgres_url(url)
        return create_engine(
            url,
            connect_args=connect_args,
            # Neon suspends idle computes after ~5 minutes, which closes connections.
            # Recycling them sooner avoids handing out dead ones, without the extra
            # round trip of pool_pre_ping on every request. A failure on a dead
            # connection is a 5xx, which the client retries safely (idempotency).
            pool_recycle=240,
            # Serverless (Vercel): each instance serves one request at a time, so keep
            # its pool tiny. Neon's pooled endpoint absorbs many instances.
            pool_size=1 if _SERVERLESS else 5,
            max_overflow=2 if _SERVERLESS else 5,
            **extra,
        )

    return create_engine(url)


def make_engines(url_str: str) -> tuple[Engine, Engine]:
    """Return (write_engine, read_engine).

    On Postgres, plain reads use a separate AUTOCOMMIT pool: no BEGIN, COMMIT or
    connection reset, so a read costs one round trip instead of about four. That
    makes a big difference to a hosted database far away. Writes keep normal
    transactions. SQLite uses one engine for both (an in-memory test DB must be shared).
    """
    if make_url(url_str).get_backend_name() != "postgresql":
        engine = make_engine(url_str)
        return engine, engine
    write = make_engine(url_str)
    read = make_engine(url_str, isolation_level="AUTOCOMMIT", pool_reset_on_return=None)
    return write, read


# Columns added after the first release. create_all() only creates missing tables,
# so an existing database (e.g. on Neon) gets these with a plain ALTER TABLE.
_ADDED_COLUMNS = {"inspections": {"updated_by_name": "VARCHAR(100) NOT NULL DEFAULT ''"}}


def _add_missing_columns(engine: Engine) -> None:
    insp = inspect(engine)
    for table, columns in _ADDED_COLUMNS.items():
        existing = {c["name"] for c in insp.get_columns(table)}
        missing = {name: ddl for name, ddl in columns.items() if name not in existing}
        if missing:
            with engine.begin() as conn:
                for name, ddl in missing.items():
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))


def init_db(engine: Engine) -> sessionmaker[Session]:
    Base.metadata.create_all(engine)
    _add_missing_columns(engine)
    session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    with session_factory() as db:
        if db.scalar(select(SyncCounter).where(SyncCounter.id == 1)) is None:
            db.add(SyncCounter(id=1, value=0))
            db.commit()
    return session_factory
