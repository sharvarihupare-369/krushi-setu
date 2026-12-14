import asyncio
import hashlib
import os
import secrets
import time
import unicodedata
from collections import Counter, defaultdict, deque
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    ValidationError,
    field_validator,
)

from . import accounts
from .db import DB, demo, dump, need, pool
from .passwords import hash_password, verify_password
from .storage import read, store, validate
from .workflow import (
    Data,
    Form,
    audit,
    checks,
    details,
    load,
    options,
    priority,
    query,
    stages,
    transition,
)

secret = os.environ["SECRET"]
origin = os.environ["ORIGIN"]
secure = origin.startswith("https:")
need(len(secret) >= 32 and (secure or demo))


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    async with await pool() as p:
        app.state.pool = p
        yield


app = FastAPI(lifespan=lifespan)
api = APIRouter(prefix="/api/v1")
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=[origin],
    allow_methods=["GET", "POST", "PUT", "PATCH"],
    allow_headers=["content-type", "x-ks"],
)


@app.middleware("http")
async def logging(req: Request, call_next: Callable) -> Response:
    start = time.monotonic()
    rid = secrets.token_hex(10)
    try:
        if req.method not in ("GET", "OPTIONS") and (
            req.headers.get("x-ks") != "1"
            or req.headers.get("origin", origin) != origin
        ):
            res = JSONResponse({"detail": "Origin"}, 403)
        elif int(req.headers.get("content-length", "0")) > 5500000:
            res = JSONResponse({"detail": "Size"}, 413)
        else:
            res = await call_next(req)
    except Exception as exc:
        req.state.error = type(exc).__name__
        res = JSONResponse({"detail": "Internal"}, 500)
    res.headers.update(
        {
            "x-request-id": rid,
            "cache-control": "private,no-store",
            "x-content-type-options": "nosniff",
        }
    )
    print(
        dump(
            dict(
                request=rid,
                method=req.method,
                path=getattr(req.scope.get("route"), "path", "unknown"),
                status=res.status_code,
                ms=int((time.monotonic() - start) * 1000),
                actor=getattr(req.state, "actor", None),
                app=req.path_params.get("ref"),
                error=getattr(
                    req.state,
                    "error",
                    res.status_code if res.status_code >= 400 else None,
                ),
            )
        ),
        flush=True,
    )
    return res


@app.exception_handler(ValidationError)
@app.exception_handler(RequestValidationError)
async def invalid(req: Request, e: RequestValidationError) -> JSONResponse:
    if req.url.path in ("/api/v1/auth/login", "/api/v1/auth/signup"):
        for err in e.errors():
            loc = err["loc"]
            if loc and loc[-1] in {"email", "name", "password"}:
                return JSONResponse({"detail": "Invalid", "field": loc[-1]}, 422)
    return JSONResponse({"detail": "Invalid"}, 422)


async def connection(req: Request) -> AsyncIterator[DB]:
    async with req.app.state.pool.acquire() as c, c.transaction():
        yield c


Conn = Annotated[DB, Depends(connection)]


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


async def actor(req: Request, c: Conn) -> Data:
    try:
        claims = jwt.decode(req.cookies.get("access", ""), secret, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        raise HTTPException(401)
    row = await c.fetchrow(
        """select u.id,u.name,u.email,u.role,u.j,j.district from users u join sessions on uid=u.id
        left join jurisdictions j on u.j=j.id where active and account_status='approved'
        and token=$1 and u.id=$2 and expires>now() for share of u""",
        claims["sid"],
        claims["uid"],
    )
    need(row, 401)
    req.state.actor = row["id"]
    return dict(row)


Authenticated = Annotated[Data, Depends(actor)]


async def officer(u: Authenticated) -> Data:
    need(u["role"] in {"district", "taluka", "field"}, 403)
    return u


async def administrator(u: Authenticated) -> Data:
    need(u["role"] == "admin", 403)
    return u


User = Annotated[Data, Depends(officer)]
Admin = Annotated[Data, Depends(administrator)]


class Login(BaseModel):
    email: EmailStr = Field(max_length=120)
    password: str = Field(min_length=1, max_length=150)

    @field_validator("email", mode="before")
    @classmethod
    def email_only(cls, value: Any) -> str:
        if not isinstance(value, str) or "<" in value or ">" in value:
            raise ValueError("Invalid email")
        return value.strip()

    @field_validator("password")
    @classmethod
    def nonblank_password(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Blank password")
        return value


attempts = defaultdict(deque)
dummy = hash_password(secrets.token_hex())


async def issue(c: DB, res: Response, uid: int) -> Data:
    token = secrets.token_urlsafe(40)
    await c.execute(
        "insert into sessions values($1,$2,now()+interval '7 days')", digest(token), uid
    )
    access = jwt.encode(
        dict(sid=digest(token), uid=uid, exp=int(time.time()) + 900),
        secret,
        algorithm="HS256",
    )
    for k, v, ttl in [("access", access, 900), ("refresh", token, 604800)]:
        res.set_cookie(k, v, max_age=ttl, httponly=True, secure=secure, samesite="lax")
    return {"ok": True}


class Signup(Login):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=80)
    password: str = Field(min_length=10, max_length=72)

    @field_validator("name", mode="before")
    @classmethod
    def officer_name(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Invalid name")
        name = " ".join(value.split())
        if not name or not name[0].isalpha() or sum(c.isalpha() for c in name) < 2:
            raise ValueError("Invalid name")
        if any(
            unicodedata.category(c)[0] not in "LM" and c not in " .’'-" for c in name
        ):
            raise ValueError("Invalid name")
        return name

    @field_validator("password")
    @classmethod
    def signup_password(cls, value: str) -> str:
        if len(value.encode()) > 72:
            raise ValueError("Password exceeds bcrypt limit")
        categories = {unicodedata.category(char) for char in value}
        if not {"Lu", "Ll", "Nd"} <= categories or not any(
            category[0] in "PS" for category in categories
        ):
            raise ValueError(
                "Include uppercase, lowercase, a digit and a special character"
            )
        return value


def throttle(req: Request) -> None:
    q = attempts[req.client.host]
    while q and time.time() - q[0] > 60:
        q.popleft()
    need(len(q) < 20, 429)
    q.append(time.time())


class Registration(Signup, accounts.Placement):
    employee_id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$")
    mobile: str = Field(pattern=r"^[6-9][0-9]{9}$")


@api.get("/auth/config")
async def auth_config(c: Conn) -> Data:
    return {"signup": demo, "locations": await accounts.locations(c) if demo else []}


async def create_officer(b: Registration, c: DB, admin_id: int | None) -> Data:
    need(await c.fetchval("select id from jurisdictions where id=$1", b.jurisdiction))
    hashed = await asyncio.to_thread(hash_password, b.password)
    status = "approved" if admin_id else "pending"
    uid = await c.fetchval(
        """insert into users(name,email,password_hash,role,j,requested_role,employee_id,mobile,
        active,account_status,approved_by,approved_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,case when $9 then now() end)
        on conflict do nothing returning id""",
        b.name,
        b.email.lower(),
        hashed,
        b.requested_role if admin_id else None,
        b.jurisdiction,
        b.requested_role,
        b.employee_id.upper(),
        b.mobile,
        bool(admin_id),
        status,
        admin_id,
    )
    need(uid, 409)
    await accounts.record(
        c, uid, admin_id, "createOfficer" if admin_id else "registration"
    )
    return {"status": status}


@api.post("/auth/signup", status_code=201)
async def signup(b: Registration, c: Conn, req: Request) -> Data:
    need(demo, 403)
    throttle(req)
    return await create_officer(b, c, None)


@api.get("/admin/users")
async def users(c: Conn, u: Admin) -> Data:
    rows = await c.fetch("""select id,name,email,role,requested_role,j,employee_id,mobile,account_status,version,rejection_reason
    from users where role is distinct from 'admin' order by (account_status='pending') desc,id desc""")
    return {"users": [dict(r) for r in rows], "locations": await accounts.locations(c)}


@api.post("/admin/users", status_code=201)
async def create_user(b: Registration, c: Conn, u: Admin) -> Data:
    return await create_officer(b, c, u["id"])


@api.patch("/admin/users/{uid}")
async def change_user(uid: int, b: accounts.AccountChange, c: Conn, u: Admin) -> Data:
    return await accounts.change(c, uid, u["id"], b)


@api.get("/admin/users/{uid}/history")
async def account_history(uid: int, c: Conn, u: Admin) -> list[Data]:
    return [
        dict(r)
        for r in await c.fetch(
            """select e.action,e.created,e.version,e.role,e.reason,
        j.district,j.taluka,a.name actor from account_events e left join users a on a.id=e.actor
        left join jurisdictions j on j.id=e.j where e.subject=$1 order by e.version desc""",
            uid,
        )
    ]


@api.post("/auth/login")
async def login(b: Login, c: Conn, req: Request, res: Response) -> Data:
    throttle(req)
    row = await c.fetchrow(
        "select id,password_hash,account_status,rejection_reason from users where email=$1 for update",
        b.email.strip().lower(),
    )
    encoded = row["password_hash"] if row else dummy
    valid = await asyncio.to_thread(verify_password, encoded, b.password)
    need(valid and row, 401)
    if row["account_status"] != "approved":
        raise HTTPException(
            403, {"status": row["account_status"], "reason": row["rejection_reason"]}
        )
    if encoded.startswith("$argon2") and len(b.password.encode()) <= 72:
        updated = await asyncio.to_thread(hash_password, b.password)
        await c.execute(
            "update users set password_hash=$1 where id=$2 and password_hash=$3",
            updated,
            row["id"],
            encoded,
        )
    return await issue(c, res, row["id"])


async def revoke(req: Request, c: DB) -> int | None:
    return await c.fetchval(
        "delete from sessions where token=$1 and expires>now() returning uid",
        digest(req.cookies.get("refresh", "")),
    )


@api.post("/auth/refresh")
async def refresh(req: Request, res: Response, c: Conn) -> Data:
    need(
        await c.fetchval(
            """select u.id from users u join sessions s on s.uid=u.id
        where s.token=$1 and u.active and u.account_status='approved' for share of u""",
            digest(req.cookies.get("refresh", "")),
        ),
        401,
    )
    uid = await revoke(req, c)
    need(uid, 401)
    return await issue(c, res, uid)


@api.post("/auth/logout")
async def logout(req: Request, res: Response, c: Conn) -> Data:
    await revoke(req, c)
    for k in ["access", "refresh"]:
        res.delete_cookie(k)
    return {}


@api.get("/auth/me")
async def me(u: Authenticated) -> Data:
    return dict(**u, demo=demo)


@app.get("/health")
async def health() -> Data:
    return dict(ok=True)


@app.get("/ready")
async def ready(c: Conn) -> Data:
    return dict(ok=await c.fetchval("select count(*)>=0 from users"))


async def scoped(c: DB, u: Data) -> list[Data]:
    rows = await c.fetch(
        query
        + """where (case when $3::text='district' then j.district=$4 else a.j=$1 end)
        and ($2::int is null or a.assigned=$2) order by a.id""",
        u["j"],
        u["id"] if u["role"] == "field" else None,
        u["role"],
        u["district"],
    )
    return [
        dict(
            {
                k: r[k]
                for k in (
                    "id",
                    "name",
                    "village",
                    "created",
                    "deadline",
                    "officer",
                    "status",
                    "assigned",
                )
            },
            **priority(r),
            actions=options(r, u),
        )
        for r in rows
    ]


@api.get("/dashboard/{section}")
async def dashboard(section: str, c: Conn, u: User) -> Any:
    rows = await scoped(c, u)
    queue = sorted([x for x in rows if x["actions"]], key=lambda a: -a["score"])
    recent = await c.fetch(
        """select app,action,created from history where app=any($1::text[]) and ($2 or previous=any($3::text[])) order by created desc limit 6""",
        [x["id"] for x in rows],
        u["role"] != "field",
        stages[4:6],
    )
    recent = [dict(r) for r in recent]
    counts = Counter(x["status"] for x in rows)
    stats = dict(
        total=len(rows),
        pending=len(rows) - counts[stages[8]] - counts[stages[9]],
        urgent=sum(x["urgent"] for x in rows),
        due=sum(x["reason"] == "due" for x in rows),
        inspection=counts[stages[4]] + counts[stages[5]],
        **{s: counts[s] for s in stages[8:]},
    )
    if section == "priority-queue":
        return queue
    if section == "recent-activity":
        return recent
    need(section == "summary", 404)
    return dict(
        stats=stats,
        counts=counts,
        queue=queue,
        recent=recent,
        stages=stages,
        villages=sorted({x["village"] for x in rows}),
        staff=sorted({x["officer"] for x in rows if x["officer"]}),
    )


@api.get("/applications")
async def listing(
    c: Conn,
    u: User,
    q: str = "",
    village: str = "",
    status: str = "",
    officer: str = "",
    urgent: str = "",
    pending: str = "",
    due: str = "",
    start: date | None = None,
    end: date | None = None,
    sort: str = "",
    view: str = "",
    page: int = Query(1, ge=1),
) -> Data:
    rows = [
        r
        for r in await scoped(c, u)
        if q.lower() in (r["id"] + " " + r["name"]).lower()
        and (not village or village == r["village"])
        and (not status or status == r["status"])
        and (not pending or r["status"] not in stages[8:10])
        and (not due or r["reason"] == "due")
        and (not urgent or r["urgent"])
        and (not officer or officer == r["officer"])
        and (not start or start <= r["created"])
        and (not end or end >= r["created"])
        and (view != "tasks" or r["actions"])
        and (view != "inspection" or r["status"] in stages[4:6])
    ]
    if sort in ("created", "days", "deadline", "score"):
        rows.sort(key=lambda x: x[sort] or date.max, reverse=sort != "deadline")
    return dict(
        rows=rows[(page - 1) * 10 : page * 10], total=len(rows), page=page, size=10
    )


@api.get("/applications/{ref}")
@api.get("/applications/{ref}/{part}")
async def detail(ref: str, c: Conn, u: User, part: str = "") -> Any:
    a = await details(c, await load(c, ref, u), u)
    for key, value in a.items():
        if isinstance(value, list):
            a[key] = [dict(v) if hasattr(v, "keys") else v for v in value]
        elif hasattr(value, "keys"):
            a[key] = dict(value)
    if not part:
        return a
    if part == "available-actions":
        return a["actions"]
    need(part in ("documents", "inspection", "history") and part in a, 403)
    return a[part]


@api.get("/documents/{doc}/preview")
async def preview(doc: UUID, c: Conn, u: User) -> Response:
    d = await c.fetchrow(
        "select app,key,mime,false photo from documents where id=$1 union all select app,key,mime,true from inspection_photos where id=$1",
        doc,
    )
    need(d, 404)
    await load(c, d["app"], u)
    need(d["photo"] or u["role"] != "field", 403)
    return Response(
        await asyncio.to_thread(read, d["key"]),
        media_type=d["mime"],
        headers={"Content-Security-Policy": "frame-ancestors 'self'"},
    )


@api.patch("/documents/{doc}/verification")
async def verify(doc: UUID, c: Conn, u: User, b: Form) -> Data:
    ref = await c.fetchval("select app from documents where id=$1", doc)
    need(ref, 404)
    a = await load(c, ref, u, b.version)
    kind = await c.fetchval("select kind from documents where id=$1", doc)
    need(
        kind
        and u["role"] == "taluka"
        and a["status"] == stages[3 if kind == "invoice" else 0],
        403,
    )
    need(b.confirm and all(len(v) <= 300 and len(k) <= 40 for k, v in b.fields.items()))
    if b.fields:
        from .ai import Fact, Finding, compare

        corrected = Finding(
            text="Officer review",
            facts=[Fact(key=k, value=v, evidence=v) for k, v in b.fields.items() if v],
            missing=[],
            warnings=[],
            sources=["document"],
        )
        a["invoice"] = await c.fetchrow("select * from invoices where app=$1", ref)
        try:
            conflicts = compare(corrected, a)
        except ArithmeticError:
            raise HTTPException(422)
        need(not conflicts or b.state != "verified")
    await c.execute(
        "update documents set state=$2,fields=$3,actor=$4,verified=now() where id=$1",
        doc,
        b.state,
        b.fields,
        u["id"],
    )
    await audit(c, a, u, "verify", kind, dict(state=b.state, fields=b.fields))
    return {}


@api.post("/applications/{ref}/documents")
@api.post("/applications/{ref}/inspection/photos")
async def upload(
    ref: str,
    file: UploadFile,
    version: int,
    c: Conn,
    u: User,
    req: Request,
    kind: str = "",
) -> Data:
    a = await load(c, ref, u, version)
    photo = req.url.path.endswith("/photos")
    need(
        ("draft" in options(a, u))
        if photo
        else ("confirm-verification" in options(a, u) and kind in a["config"]["docs"]),
        403,
    )
    data = await file.read(5242881)
    await asyncio.to_thread(validate, data, file.content_type, photo)
    key = await asyncio.to_thread(store, data)
    if photo:
        await c.execute(
            "insert into inspection_photos(app,key,mime) values($1,$2,$3)",
            ref,
            key,
            file.content_type,
        )
    else:
        await c.execute(
            """insert into documents(app,kind,key,mime,hash) values($1,$2,$3,$4,$5) on conflict(app,kind) do update set key=$3,mime=$4,hash=$5,state='pending',fields=null,actor=null,verified=null""",
            ref,
            kind,
            key,
            file.content_type,
            digest_bytes(data),
        )
    await audit(c, a, u, "upload", kind if not photo else "photo")
    return {}


def digest_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@api.post("/demo/applications/{ref}/{action}")
@api.post("/applications/{ref}/inspection/{action}")
@api.put("/applications/{ref}/inspection/{action}")
@api.post("/applications/{ref}/{action}")
async def act(ref: str, action: str, b: Form, c: Conn, u: User, req: Request) -> Any:
    if action in ("submit-installation", "resubmit"):
        need(demo and "/demo/" in req.url.path, 404)
    a = await details(c, await load(c, ref, u, b.version), u)
    if action == "verify-eligibility":
        need(u["role"] == "taluka", 403)
        return checks(a, a["documents"])
    if action == "submit":
        a["invoice_date"] = await c.fetchval(
            "select issued from invoices where app=$1", ref
        )
    await transition(c, a, u, action, b)
    return {"ok": True}


@api.post("/applications/{ref}/ai/{feature}")
async def assist(
    ref: str,
    feature: str,
    c: Conn,
    u: User,
    b: Form,
    res: Response,
    doc: UUID | None = None,
) -> Data:
    from .ai import run

    a = await details(c, await load(c, ref, u), u)
    need(b.version == a["version"], 409)
    result = await run(c, u, a, feature, b, doc)
    if not result:
        res.status_code = 503
    return result


app.include_router(api)
