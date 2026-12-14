"""Administrative account transitions. Call inside the request transaction."""

from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .db import DB, need
from .workflow import Data, stages

Officer = Literal["field", "taluka", "district"]


class Placement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requested_role: Officer
    jurisdiction: int = Field(gt=0)


class AccountChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int = Field(gt=0)
    action: Literal["approve", "reject", "update", "deactivate", "activate"]
    role: Officer | None = None
    jurisdiction: int | None = Field(default=None, gt=0)
    reason: str = Field(default="", max_length=500)


async def locations(c: DB) -> list[Data]:
    return [
        dict(row)
        for row in await c.fetch(
            "select id,district,taluka from jurisdictions where intake_enabled order by district,taluka"
        )
    ]


async def record(
    c: DB, uid: int, actor: int | None, action: str, reason: str | None = None
) -> None:
    await c.execute(
        """insert into account_events(subject,actor,action,role,j,reason,version)
    select id,$2,$3,coalesce(role,requested_role),j,$4,version from users where id=$1""",
        uid,
        actor,
        action,
        reason,
    )


async def change(c: DB, uid: int, actor: int, b: AccountChange) -> Data:
    need(actor != uid, 403)
    row = await c.fetchrow(
        "select role,j,account_status,version from users where id=$1 for update", uid
    )
    need(row, 404)
    need(row["role"] != "admin", 403)
    need(row["version"] == b.version, 409)
    before, after = {
        "approve": ("pending", "approved"),
        "reject": ("pending", "rejected"),
        "update": ("approved", "approved"),
        "deactivate": ("approved", "inactive"),
        "activate": ("inactive", "approved"),
    }[b.action]
    need(row["account_status"] == before, 409)
    role, j = row["role"], row["j"]
    if b.action in ("approve", "update"):
        need(
            b.role
            and b.jurisdiction
            and await c.fetchval(
                "select id from jurisdictions where id=$1 and intake_enabled for share",
                b.jurisdiction,
            )
        )
        role, j = b.role, b.jurisdiction
        if b.action == "update":
            need((role, j) != (row["role"], row["j"]))
            if row["role"] == "field" and await c.fetchval(
                "select exists(select 1 from applications where assigned=$1 and status=any($2::text[]))",
                uid,
                stages[4:6],
            ):
                raise HTTPException(409, "openInspections")
    else:
        need(b.role is None and b.jurisdiction is None)
    reason = b.reason.strip() if b.action == "reject" else None
    need(b.action != "reject" or reason)
    await c.execute(
        """update users set role=$2,j=$3,account_status=$4,active=($4='approved'),
        approved_by=case when $5 then $6 else approved_by end,
        approved_at=case when $5 then now() else approved_at end,
        rejection_reason=$7,version=version+1 where id=$1""",
        uid,
        role,
        j,
        after,
        b.action == "approve",
        actor,
        reason,
    )
    await c.execute("delete from sessions where uid=$1", uid)
    await record(c, uid, actor, b.action, reason)
    return {"status": after}
