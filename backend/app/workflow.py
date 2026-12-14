from datetime import date, timedelta
from decimal import Decimal
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .db import DB, demo, need, today

Data = dict[str, Any]
stages = [
    "DOCUMENT_VERIFICATION",
    "PRE_SANCTION_PENDING",
    "AWAITING_INSTALLATION",
    "INVOICE_VERIFICATION",
    "FIELD_INSPECTION_PENDING",
    "FIELD_INSPECTION_IN_PROGRESS",
    "RECOMMENDATION_PENDING",
    "FINAL_REVIEW",
    "APPROVED",
    "REJECTED",
    "RETURNED",
]
actions = [
    "confirm-verification",
    "pre-sanction",
    "submit-installation",
    "verify-invoice",
    "start",
    "draft",
    "recommend",
    "approve",
]
roles = ["taluka"] * 4 + ["field"] * 2 + ["taluka", "district", "", "", "taluka"]
query = """select a.*,f.name,f.village,f.category,j.district,j.taluka,r.config,r.scheme,u.name officer
 from applications a join farmers f on f.id=a.farmer join jurisdictions j on j.id=a.j join scheme_rules r on r.version=a.rule left join users u on a.assigned=u.id """


class Form(BaseModel):
    language: Literal["mr", "en"] = "mr"
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    version: int
    confirm: bool = False
    remarks: str = Field("", max_length=2000)
    target: str = ""
    assigned: int | None = None
    answers: dict[str, Literal["yes", "no", "unknown"]] = {}
    observations: str = Field("", max_length=2000)
    report: str = Field("", max_length=4000)
    visited: date | None = None
    location: tuple[float, float] | None = None
    invoice_number: str = Field("", max_length=80)
    invoice_dealer: str = Field("", max_length=100)
    invoice_issued: date | None = None
    invoice_amount: Decimal | None = Field(None, gt=0, max_digits=12, decimal_places=2)
    state: Literal["pending", "verified", "missing", "inconsistent", "clarify"] = (
        "pending"
    )
    fields: dict[str, str] = Field(default_factory=dict, max_length=18)


def allowed(a: Data, u: Data) -> bool:
    if u["role"] == "district":
        return bool(u.get("district")) and a.get("district") == u["district"]
    return a["j"] == u["j"] and (
        u["role"] == "taluka" or (u["role"] == "field" and a["assigned"] == u["id"])
    )


def options(a: Data, u: Data) -> list[str]:
    i = stages.index(a["status"])
    if not allowed(a, u) or roles[i] != u["role"]:
        return []
    if i in (2, 10):
        if a.get("officer_intake"):
            return ["receiveInvoice" if i == 2 else "recordCorrection"]
        return [actions[2] if i == 2 else "resubmit"] if demo else []
    return [actions[i]] + (
        ["submit"]
        if i == 5
        else ["reject", "return"]
        if i == 7
        else ["return"]
        if i in (0, 1, 3, 6)
        else []
    )


def targets(i: int) -> list[str]:
    return [stages[n] for n in (0, 3, 4, 6) if n <= i]


def priority(a: Data) -> Data:
    i = stages.index(a["status"])
    days = (today() - a["updated"].astimezone(ZoneInfo("Asia/Kolkata")).date()).days
    cfg = a.get("config", {})
    due = (
        i == 2
        and a["deadline"] is not None
        and (a["deadline"] - today()).days <= cfg.get("dueDays", 5)
    )
    return dict(
        days=days,
        urgent=i not in (8, 9)
        and (due or days >= cfg.get("pendingDays", 10) or i == 10),
        reason="due"
        if due
        else "correction"
        if i == 10
        else "inspection"
        if i in (4, 5)
        else "waiting",
        score=days
        + 100 * due
        + 60 * (i == 10)
        + 5 * (i in (4, 5) and bool(a["assigned"])),
    )


def checks(a: Data, docs: list) -> list[Data]:
    cfg = a["config"]

    def rule(key: str, evidence: Any, passed: bool | None) -> Data:
        return dict(
            id=key,
            description=key,
            explanation="verifiedFinding"
            if passed
            else "unknownFinding"
            if passed is None
            else "failedFinding",
            evidence=evidence,
            result="UNKNOWN" if passed is None else "PASS" if passed else "FAIL",
            version=a["rule"],
            source=cfg["source"],
        )

    states = {d["kind"]: d["state"] for d in docs}
    return [
        rule(
            "areaLimit",
            [str(a["area"]), cfg["maxHa"]],
            None if not a["area"] else 0 < a["area"] <= cfg["maxHa"],
        ),
        rule(
            "holding",
            a["land"] and str(a["land"]),
            None if a["land"] is None or a["area"] is None else a["area"] <= a["land"],
        ),
        rule(
            "category", a["category"], True if a["category"] in cfg["rates"] else None
        ),
    ] + [
        rule(
            k,
            states.get(k),
            True
            if states.get(k) == "verified"
            else False
            if states.get(k) == "inconsistent"
            else None,
        )
        for k in cfg["docs"]
    ]


def calculate(a: Data, invoice: Data) -> Data:
    cfg = a["config"]
    cap = Decimal(cfg["exampleCapPerHa"]) * a["area"]
    base = min(cap, a["cost"], invoice["amount"])
    rate = cfg["rates"][a["category"]]
    return dict(
        cap=str(cap),
        base=str(base),
        rate=rate,
        subsidy=str((base * rate / 100).quantize(Decimal(".01"))),
    )


def issues(a: Data, invoice: Data, pre: Data) -> list[str]:
    if not invoice:
        return ["invoice"]
    return [
        k
        for k, v in dict(
            issued=pre and pre["issued"] <= invoice["issued"] <= a["deadline"],
            amount=0 < invoice["amount"] <= a["cost"],
            area=invoice["area"] == a["area"],
            dealer=invoice["dealer"],
            number=invoice["number"],
        ).items()
        if not v
    ]


async def load(c: DB, ref: str, u: Data, version: int | None = None) -> Data:
    row = await c.fetchrow(
        query + " where a.id=$1" + (" for update of a" if version is not None else ""),
        ref,
    )
    need(row, 404)
    a = dict(row)
    need(allowed(a, u), 403)
    need(version is None or version == a["version"], 409)
    return a


async def details(c: DB, a: Data, u: Data) -> Data:
    ref = a["id"]
    i = stages.index(a["status"])
    docs = await c.fetch(
        "select id,kind,state,fields,actor,verified,filename from documents where app=$1 order by kind",
        ref,
    )
    a.update(priority(a), actions=options(a, u), targets=targets(i), owner=roles[i])
    a["progress"] = [
        {
            "id": label,
            "complete": i > n and i < 9,
            "current": i == n,
            "labels": a["config"].get("stageLabels", {}).get(label, {}),
        }
        for n, label in enumerate(stages[:9])
    ]
    a["inspection"] = await c.fetchrow("select * from inspections where app=$1", ref)
    a["photos"] = await c.fetch("select id from inspection_photos where app=$1", ref)
    a["history"] = await c.fetch(
        """select h.*,coalesce(u.name,'System') actor_name from history h left join users u on u.id=h.actor where app=$1 order by h.id""",
        ref,
    )
    if u["role"] == "field":
        for k in ("cost", "recommended", "category"):
            a.pop(k, None)
        a["history"] = [h for h in a["history"] if h["previous"] in stages[4:6]]
        return a
    a["documents"] = docs
    a["checks"] = checks(a, docs)
    a["pre"] = await c.fetchrow("select * from pre_sanctions where app=$1", ref)
    a["invoice"] = await c.fetchrow("select * from invoices where app=$1", ref)
    if a["invoice"]:
        a["issues"] = issues(a, a["invoice"], a["pre"])
        a["calculation"] = calculate(a, a["invoice"])
    a["staff"] = await c.fetch(
        "select id,name from users where role='field' and active and j=$1", a["j"]
    )
    return a


async def audit(
    c: DB,
    a: Data,
    u: Data,
    action: str,
    remarks: str = "",
    extra: Any = None,
    new: str | None = None,
) -> None:
    status = new or a["status"]
    await c.execute(
        "insert into history(app,actor,action,previous,status,remarks,details) values($1,$2,$3,$4,$5,$6,$7)",
        a["id"],
        u["id"],
        action,
        a["status"],
        status,
        remarks,
        extra,
    )
    if action != "ai":
        await c.execute(
            "update applications set version=version+1,status=$2,updated=case when status=$2 then updated else now() end where id=$1",
            a["id"],
            status,
        )


async def reset_correction(c: DB, a: Data, destination: str) -> None:
    ref = a["id"]
    stage = stages.index(destination)
    await c.execute(
        "update applications set target=null,recommended=null where id=$1", ref
    )
    if stage <= 4:
        await c.execute("delete from inspections where app=$1", ref)
        await c.execute("delete from inspection_photos where app=$1", ref)
    if stage <= 3:
        await c.execute("update applications set assigned=null where id=$1", ref)
    if stage == 3:
        await c.execute("update invoices set actor=null where app=$1", ref)
        await c.execute(
            "update documents set state='pending',verified=null,actor=null where app=$1 and kind='invoice'",
            ref,
        )
    if stage == 0:
        await c.execute("delete from pre_sanctions where app=$1", ref)
        await c.execute("delete from invoices where app=$1", ref)
        await c.execute("delete from documents where app=$1 and kind='invoice'", ref)
        await c.execute("update applications set deadline=null where id=$1", ref)
        await c.execute(
            "update documents set state='pending',verified=null,actor=null where app=$1",
            ref,
        )


async def transition(c: DB, a: Data, u: Data, action: str, b: Form) -> None:
    need(
        action in options(a, u),
        403 if roles[stages.index(a["status"])] != u["role"] else 409,
    )
    need(b.confirm or action == "draft")
    ref = a["id"]
    i = stages.index(a["status"])
    new = stages[(i + 1) % len(stages)]
    extra = {}
    if action in ("return", "reject"):
        need(b.remarks)
        new = stages[9]
        if action == "return":
            need(b.target in targets(i))
            new = stages[10]
            extra = {"target": b.target}
            await c.execute(
                "update applications set target=$2 where id=$1", ref, b.target
            )
    elif action == "recordCorrection":
        need(b.remarks)
        new = a["target"]
        await reset_correction(c, a, new)
    elif action == "resubmit":
        from .samples import correct

        new = a["target"]
        await correct(c, a, new)
    elif i == 0:
        if any(r["result"] != "PASS" for r in a["checks"]):
            raise HTTPException(422, "verificationIncomplete")
        extra = {"rules": a["checks"]}
        await c.execute(
            "insert into eligibility_checks(app,actor,results) values($1,$2,$3)",
            ref,
            u["id"],
            a["checks"],
        )
    elif i == 1:
        need(b.remarks)
        deadline = today() + timedelta(days=a["config"]["days"])
        extra = dict(
            area=str(a["area"]),
            cost=str(a["cost"]),
            deadline=str(deadline),
            version=a["rule"],
        )
        await c.execute(
            "insert into pre_sanctions values($1,$2,$3,$4,$5)",
            ref,
            u["id"],
            today(),
            b.remarks,
            extra,
        )
        await c.execute(
            "update applications set deadline=$2 where id=$1", ref, deadline
        )
    elif action == "receiveInvoice":
        need(
            b.invoice_number
            and b.invoice_dealer
            and b.invoice_issued
            and b.invoice_amount
        )
        need(
            a["pre"]
            and a["pre"]["issued"] <= b.invoice_issued <= min(today(), a["deadline"])
        )
        need(b.invoice_amount <= a["cost"])
        need(any(doc["kind"] == "invoice" for doc in a["documents"]))
        await c.execute(
            """insert into invoices(app,number,issued,dealer,amount,area)
            values($1,$2,$3,$4,$5,$6)""",
            ref,
            b.invoice_number,
            b.invoice_issued,
            b.invoice_dealer,
            b.invoice_amount,
            a["area"],
        )
    elif i == 2:
        from .samples import invoice

        await invoice(c, a, today())
    elif i == 3:
        need(
            not a["issues"]
            and any(
                d["kind"] == "invoice" and d["state"] == "verified"
                for d in a["documents"]
            )
        )
        need(
            await c.fetchval(
                "select id from users where id=$1 and active and role='field' and j=$2 for share",
                b.assigned,
                a["j"],
            )
        )
        extra = {"assigned": b.assigned}
        await c.execute(
            "update applications set assigned=$2 where id=$1", ref, b.assigned
        )
        await c.execute("update invoices set actor=$2 where app=$1", ref, u["id"])
    elif i == 5:
        submit = action == "submit"
        need(set(b.answers) <= set(a["config"]["questions"]))
        if b.location:
            need(abs(b.location[0]) <= 90 and abs(b.location[1]) <= 180)
        if submit:
            need(
                b.visited
                and a["invoice_date"] <= b.visited <= today()
                and b.report
                and len(b.answers) == len(a["config"]["questions"])
            )
        else:
            new = a["status"]
        await c.execute(
            """insert into inspections values($1,$2,$3,$4,$5,$6,$7,case when $8 then now() end)
 on conflict(app) do update set answers=$3,observations=$4,visited=$5,location=$6,report=$7,submitted=excluded.submitted,actor=$2""",
            ref,
            u["id"],
            b.answers,
            b.observations,
            b.visited,
            b.location,
            b.report,
            submit,
        )
        extra = {"report": b.report, "answers": b.answers}
    elif i in (6, 7):
        need(
            a["pre"]
            and a["invoice"]["actor"]
            and not a["issues"]
            and a["inspection"]
            and a["inspection"]["submitted"]
            and all(x["result"] == "PASS" for x in a["checks"])
        )
        need(a["inspection"]["answers"] == a["config"]["clear"])
        extra = a["calculation"]
        amount = Decimal(extra["subsidy"])
        if i == 6:
            await c.execute(
                "update applications set recommended=$2 where id=$1", ref, amount
            )
        else:
            need(a["recommended"] == amount)
    if action in ("approve", "reject", "return"):
        await c.execute(
            "insert into decisions(app,actor,action,reason,target,amount) values($1,$2,$3,$4,$5,$6)",
            ref,
            u["id"],
            action,
            b.remarks,
            b.target,
            a["recommended"] if action == "approve" else None,
        )
    await audit(c, a, u, action, b.remarks, extra, new)
