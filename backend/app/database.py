import os
from pathlib import Path
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

db_url = settings.DATABASE_URL.strip()
if db_url.startswith("postgres://"):  # SQLAlchemy only accepts the long form
    db_url = db_url.replace("postgres://", "postgresql://", 1)

# Render sets RENDER=true. Its disk is wiped on every restart, so SQLite there would lose farmer accounts.
if os.getenv("RENDER") and not db_url.startswith("postgresql"):
    raise RuntimeError("Set DATABASE_URL to your Supabase/Postgres URL. SQLite data is erased when Render restarts.")

if db_url.startswith("sqlite"):
    # Ensure local sqlite directory exists
    if ":///" in db_url and ":memory:" not in db_url:
        db_file = Path(db_url.split(":///", 1)[1])
        db_file.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        db_url,
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
else:
    # PostgreSQL / Supabase Session Pooler optimized pool settings
    engine = create_engine(
        db_url,
        pool_size=settings.DB_POOL_SIZE,
        max_overflow=settings.DB_MAX_OVERFLOW,
        pool_pre_ping=True,
        pool_recycle=1800,
        future=True,
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def prepare_database(bind=engine) -> None:
    """Creates missing tables, then adds missing optional columns, so an update never needs an empty database."""
    Base.metadata.create_all(bind=bind)
    with bind.begin() as conn:
        for table in Base.metadata.sorted_tables:
            existing = {c["name"] for c in inspect(conn).get_columns(table.name)}
            for column in table.columns:
                if column.name not in existing:
                    if not column.nullable:
                        raise RuntimeError(f"{table.name}.{column.name} is required, so it cannot be added automatically.")
                    kind = column.type.compile(dialect=conn.dialect)
                    conn.execute(text(f"ALTER TABLE {table.name} ADD COLUMN {column.name} {kind}"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
