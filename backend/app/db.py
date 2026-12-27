from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import settings

url = settings.database_url
# Supabase/Heroku style URLs -> async driver
if url.startswith("postgres://"):
    url = url.replace("postgres://", "postgresql+asyncpg://", 1)
elif url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+asyncpg://", 1)

engine = create_async_engine(url, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_add_missing_columns)


def _add_missing_columns(sync_conn) -> None:
    """create_all doesn't add new columns to existing tables. Add the few
    we've introduced since launch, so old databases keep working."""
    from sqlalchemy import inspect, text

    cols = {c["name"] for c in inspect(sync_conn).get_columns("agents")}
    if "avatar" not in cols:
        sync_conn.execute(text("ALTER TABLE agents ADD COLUMN avatar VARCHAR(24) DEFAULT 'av_voltex'"))


__all__ = ["AsyncSession", "Base", "SessionLocal", "get_db", "init_db"]
