from collections.abc import AsyncGenerator
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import settings

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    future=True,
)


@event.listens_for(engine.sync_engine, "connect")
def _set_sqlite_pragmas(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
    finally:
        cursor.close()


AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def init_db() -> None:
    # Import models so metadata is populated before create_all
    from . import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Non-destructive lightweight SQLite column migrations for existing databases
        visit_cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(city_visits)"))).all()}
        if "cover_photo_id" not in visit_cols:
            await conn.execute(text("ALTER TABLE city_visits ADD COLUMN cover_photo_id INTEGER"))
        photo_cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(photos)"))).all()}
        if "tags_json" not in photo_cols:
            await conn.execute(text("ALTER TABLE photos ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'"))


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
