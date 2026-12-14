import json
import os
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import asyncpg
from fastapi import HTTPException

from .database_url import async_dsn

DB = asyncpg.Connection
env = os.getenv
demo = env("DEMO") == "true"


def today() -> date:
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def need(ok: Any, code: int = 422) -> None:
    if not ok:
        raise HTTPException(code, "Request refused")


def dump(value: Any) -> str:
    return json.dumps(value, default=str, ensure_ascii=False, sort_keys=True)


async def connect(c: DB) -> None:
    await c.set_type_codec(
        "jsonb", schema="pg_catalog", encoder=dump, decoder=json.loads
    )


async def pool() -> asyncpg.Pool:
    return await asyncpg.create_pool(
        async_dsn(os.environ["DATABASE_URL"]),
        init=connect,
        min_size=1,
        max_size=8,
        statement_cache_size=0,
    )
