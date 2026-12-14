"""Create the first administrator from the server console only."""

import asyncio
from getpass import getpass

from .accounts import record
from .db import pool
from .main import Signup
from .passwords import hash_password


async def bootstrap(data: Signup) -> None:
    hashed = await asyncio.to_thread(hash_password, data.password)
    async with await pool() as p, p.acquire() as c, c.transaction():
        await c.execute("lock table users in share row exclusive mode")
        if await c.fetchval("select exists(select 1 from users where role='admin')"):
            raise SystemExit("An administrator already exists.")
        uid = await c.fetchval(
            """insert into users(name,email,password_hash,role,approved_at)
            values($1,$2,$3,'admin',now()) on conflict do nothing returning id""",
            data.name,
            data.email.lower(),
            hashed,
        )
        if not uid:
            raise SystemExit("Choose an unused administrator email.")
        await record(c, uid, None, "bootstrap")


if __name__ == "__main__":
    name = input("Administrator name: ")
    email = input("Email: ")
    password = getpass("Password: ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords do not match.")
    try:
        data = Signup(name=name, email=email, password=password)
    except ValueError:
        raise SystemExit("Check name, email and password requirements.") from None
    asyncio.run(bootstrap(data))
