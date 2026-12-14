import asyncio
import hashlib
import os
import sys
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from io import BytesIO

from reportlab.pdfgen.canvas import Canvas

from .db import DB, demo, need, pool, today
from .passwords import hash_password
from .storage import store
from .workflow import Data, actions, calculate, checks, stages

clear = dict(
    installed="yes", working="yes", matches="yes", water="yes", discrepancy="no"
)
config = dict(
    source="https://mahadbt.maharashtra.gov.in/Farmer/SchemeData/SchemeData?str=E9DDFA703C38E51AC7B56240D6D84F28",
    maxHa=5,
    rates=dict(small=55, other=45),
    exampleCapPerHa="60000",
    days=30,
    docs=["7-12", "8-A", "identity", "electricity"],
    questions=list(clear),
    clear=clear,
)


async def document(
    c: DB, ref: str, kind: str, fields: Data, actor: int | None = None
) -> None:
    stream = BytesIO()
    pdf = Canvas(stream, pagesize=(460, 360))
    pdf.setFont("Helvetica-Bold", 19)
    pdf.drawString(30, 310, "DEMO / SAMPLE   |   " + kind)
    for n, (k, v) in enumerate(fields.items()):
        pdf.drawString(30, 270 - n * 29, f"{k}  :  {v}")
    pdf.save()
    data = stream.getvalue()
    await c.execute(
        """insert into documents(app,kind,key,mime,hash,state,actor,verified) values($1,$2,$3,'application/pdf',$4,$5,$6,case when $6::int is not null then now() end)
 on conflict(app,kind) do update set key=excluded.key,hash=excluded.hash,mime=excluded.mime,state=excluded.state,actor=null,verified=null,fields=null,filename=null""",
        ref,
        kind,
        store(data),
        hashlib.sha256(data).hexdigest(),
        "verified" if actor else "pending",
        actor,
    )


async def invoice(
    c: DB, a: Data, issued: date, actor: int | None = None, bad: bool = False
) -> None:
    ref = a["id"]
    f = dict(
        number="INV-" + ref,
        issued=issued,
        dealer="Sample Drip",
        amount=a["cost"] + (5000 if bad else 0),
        area=a["area"],
    )
    await c.execute(
        "insert into invoices values($1,$2,$3,$4,$5,$6,$7) on conflict(app) do update set issued=$3,amount=$5,actor=null",
        ref,
        *f.values(),
        actor,
    )
    await document(c, ref, "invoice", dict(**f, items="Drip kit"), actor)


async def papers(c: DB, a: Data, actor: int | None = None, n: int = 0) -> None:
    for kind in a["config"]["docs"]:
        if n == 2 and kind == "8-A":
            continue
        fields = dict(
            owner=a["name"], village=a["village"], survey=a["survey"], land=a["land"]
        )
        if kind == "7-12":
            if n == 3:
                fields["owner"] = "Demo Desai"
            if n == 4:
                fields["land"] = "9"
            if n == 5:
                fields = {"owner": "????"}
        await document(c, a["id"], kind, fields, actor)


async def correct(c: DB, a: Data, target: str) -> None:
    ref = a["id"]
    i = stages.index(target)
    await c.execute(
        "update applications set target=null,recommended=null where id=$1", ref
    )
    if i <= 4:
        await c.execute("delete from inspections where app=$1", ref)
        await c.execute("delete from inspection_photos where app=$1", ref)
    if i <= 3:
        await c.execute("update applications set assigned=null where id=$1", ref)
    if i == 0:
        await c.execute("delete from pre_sanctions where app=$1", ref)
        await c.execute("delete from invoices where app=$1", ref)
        await c.execute("delete from documents where app=$1 and kind='invoice'", ref)
        await c.execute(
            "update applications set deadline=null,land=coalesce(land,2) where id=$1",
            ref,
        )
        await papers(c, {**a, "land": a["land"] or 2})
    if i == 3:
        await invoice(c, a, a["invoice"]["issued"])


JURISDICTIONS: list[tuple[str, str]] = [
    ("Kolhapur", "Karvir"),
    ("Kolhapur", "Hatkanangale"),
    ("Kolhapur", "Shirol"),
    ("Kolhapur", "Kagal"),
    ("Pune", "Baramati"),
    ("Pune", "Haveli"),
    ("Pune", "Junnar"),
    ("Satara", "Karad"),
    ("Satara", "Phaltan"),
    ("Satara", "Wai"),
    ("Sangli", "Miraj"),
    ("Sangli", "Walwa"),
    ("Sangli", "Tasgaon"),
    ("Solapur", "Pandharpur"),
    ("Solapur", "Barshi"),
    ("Nashik", "Niphad"),
    ("Nashik", "Sinnar"),
]

EXTRA_OFFICERS: list[tuple[str, str, str, str, str]] = [
    (
        "taluka",
        "M. Deshmukh",
        "taluka.hatkanangale@krushisetu.demo",
        "Kolhapur",
        "Hatkanangale",
    ),
    (
        "field",
        "V. Kulkarni",
        "field.hatkanangale@krushisetu.demo",
        "Kolhapur",
        "Hatkanangale",
    ),
    ("taluka", "P. Chougule", "taluka.shirol@krushisetu.demo", "Kolhapur", "Shirol"),
    ("field", "S. More", "field.shirol@krushisetu.demo", "Kolhapur", "Shirol"),
    ("taluka", "N. Salunkhe", "taluka.kagal@krushisetu.demo", "Kolhapur", "Kagal"),
    ("field", "K. Bhosale", "field.kagal@krushisetu.demo", "Kolhapur", "Kagal"),
    ("district", "D. Pawar", "district.pune@krushisetu.demo", "Pune", "Baramati"),
    ("taluka", "R. Jagtap", "taluka.baramati@krushisetu.demo", "Pune", "Baramati"),
    ("field", "S. Taware", "field.baramati@krushisetu.demo", "Pune", "Baramati"),
    ("field", "A. Kakade", "field.baramati2@krushisetu.demo", "Pune", "Baramati"),
    ("taluka", "G. Tupe", "taluka.haveli@krushisetu.demo", "Pune", "Haveli"),
    ("field", "P. Shitole", "field.haveli@krushisetu.demo", "Pune", "Haveli"),
    ("taluka", "V. Borhade", "taluka.junnar@krushisetu.demo", "Pune", "Junnar"),
    ("field", "M. Tambe", "field.junnar@krushisetu.demo", "Pune", "Junnar"),
    ("district", "S. Chavan", "district.satara@krushisetu.demo", "Satara", "Karad"),
    ("taluka", "A. Mohite", "taluka.karad@krushisetu.demo", "Satara", "Karad"),
    ("field", "R. Yadav", "field.karad@krushisetu.demo", "Satara", "Karad"),
    ("field", "T. Salvi", "field.karad2@krushisetu.demo", "Satara", "Karad"),
    ("taluka", "N. Nimbalkar", "taluka.phaltan@krushisetu.demo", "Satara", "Phaltan"),
    ("field", "D. Shinde", "field.phaltan@krushisetu.demo", "Satara", "Phaltan"),
    ("taluka", "P. Pisal", "taluka.wai@krushisetu.demo", "Satara", "Wai"),
    ("field", "S. Mandhare", "field.wai@krushisetu.demo", "Satara", "Wai"),
    ("district", "K. Desai", "district.sangli@krushisetu.demo", "Sangli", "Miraj"),
    ("taluka", "U. Kore", "taluka.miraj@krushisetu.demo", "Sangli", "Miraj"),
    ("field", "R. Mali", "field.miraj@krushisetu.demo", "Sangli", "Miraj"),
    ("taluka", "S. Patil", "taluka.walwa@krushisetu.demo", "Sangli", "Walwa"),
    ("field", "A. Naik", "field.walwa@krushisetu.demo", "Sangli", "Walwa"),
    ("taluka", "M. Sawant", "taluka.tasgaon@krushisetu.demo", "Sangli", "Tasgaon"),
    ("field", "V. Lad", "field.tasgaon@krushisetu.demo", "Sangli", "Tasgaon"),
    (
        "district",
        "B. Deshpande",
        "district.solapur@krushisetu.demo",
        "Solapur",
        "Pandharpur",
    ),
    (
        "taluka",
        "H. Paricharak",
        "taluka.pandharpur@krushisetu.demo",
        "Solapur",
        "Pandharpur",
    ),
    ("field", "S. Kawade", "field.pandharpur@krushisetu.demo", "Solapur", "Pandharpur"),
    ("taluka", "R. Raut", "taluka.barshi@krushisetu.demo", "Solapur", "Barshi"),
    ("field", "P. Gadade", "field.barshi@krushisetu.demo", "Solapur", "Barshi"),
    ("district", "M. Aher", "district.nashik@krushisetu.demo", "Nashik", "Niphad"),
    ("taluka", "S. Bankar", "taluka.niphad@krushisetu.demo", "Nashik", "Niphad"),
    ("field", "D. Mogal", "field.niphad@krushisetu.demo", "Nashik", "Niphad"),
    ("taluka", "V. Waje", "taluka.sinnar@krushisetu.demo", "Nashik", "Sinnar"),
    ("field", "K. Sangale", "field.sinnar@krushisetu.demo", "Nashik", "Sinnar"),
]

EXTRA_CASES: list[tuple[str, str, str, str, str, int]] = [
    ("Pune", "Baramati", "Malegaon", "Rohan Kokare", "sugarcane", 0),
    ("Pune", "Baramati", "Supa", "Priya Gawade", "pomegranate", 3),
    ("Pune", "Baramati", "Katewadi", "Amol Kale", "grapes", 4),
    ("Pune", "Haveli", "Uruli Kanchan", "Sunita Zambre", "sugarcane", 6),
    ("Pune", "Junnar", "Narayangaon", "Vaibhav Gunjal", "banana", 7),
    ("Satara", "Karad", "Umbraj", "Deepak Thorat", "sugarcane", 1),
    ("Satara", "Karad", "Masur", "Manisha More", "sugarcane", 5),
    ("Satara", "Phaltan", "Sakharwadi", "Yogesh Madane", "pomegranate", 7),
    ("Satara", "Wai", "Bavdhan", "Pallavi Bodake", "sugarcane", 8),
    ("Sangli", "Miraj", "Mhaishal", "Nitin Magdum", "grapes", 0),
    ("Sangli", "Miraj", "Arag", "Shubhangi Chougule", "pomegranate", 3),
    ("Sangli", "Walwa", "Islampur", "Ajit Khot", "sugarcane", 4),
    ("Sangli", "Tasgaon", "Savlaj", "Archana Kumbhar", "grapes", 7),
    ("Solapur", "Pandharpur", "Kasegaon", "Vikas Bhosale", "pomegranate", 2),
    ("Solapur", "Pandharpur", "Wakhari", "Renuka Kulkarni", "sugarcane", 6),
    ("Solapur", "Barshi", "Vairag", "Santosh Shinde", "banana", 7),
    ("Nashik", "Niphad", "Pimpalgaon", "Kishor Pawar", "grapes", 3),
    ("Nashik", "Niphad", "Lasalgaon", "Meenakshi Jadhav", "grapes", 5),
    ("Nashik", "Sinnar", "Musalgaon", "Harish Avhad", "pomegranate", 7),
]


async def _seed_case(
    c: DB,
    *,
    n: int,
    i: int,
    j: int,
    name: str,
    village: str,
    crop: str,
    t: int,
    field_id: int,
    district_id: int,
    conditional: Data,
) -> None:
    ref = f"KS-{1000 + n}"
    if await c.fetchval("select id from applications where id=$1", ref):
        return
    category = "other" if n % 4 == 0 else "small"
    await c.execute(
        "insert into farmers values($1,$2,$3,$4)",
        "F" + ref,
        name,
        village,
        category,
    )
    issued = today() - timedelta(days=28 if n == 8 else 15)
    row = await c.fetchrow(
        """insert into applications(id,farmer,j,rule,status,assigned,land,area,survey,crop,cost,created,deadline,target,updated)
 values($1,$2,$3,$13,$4,$5,$6,1,$7,$14,$8,$9,$10,$11,$12) returning *""",
        ref,
        "F" + ref,
        j,
        stages[i],
        field_id if 4 <= i < 10 else None,
        None if n == 6 else 2,
        str(50 + n),
        48000 + n * 800,
        issued - timedelta(days=7),
        issued + timedelta(days=30) if 2 <= i < 10 else None,
        stages[0] if i == 10 else None,
        datetime.now(UTC) - timedelta(days=n % 13),
        "demo-v1-category" if n == 5 else "demo-v1",
        crop,
    )
    a = dict(
        row,
        name=name,
        village=village,
        category=category,
        config=conditional if n == 5 else config,
    )
    await papers(c, a, t if 0 < i < 10 else None, n)
    if 0 < i < 10:
        await c.execute(
            "insert into eligibility_checks(app,actor,results) values($1,$2,$3)",
            ref,
            t,
            checks(a, await c.fetch("select * from documents where app=$1", ref)),
        )
    if 2 <= i < 10:
        await c.execute(
            "insert into pre_sanctions values($1,$2,$3,'Demo',$4)",
            ref,
            t,
            issued,
            dict(cost=str(a["cost"]), area="1", version=a["rule"]),
        )
    if 3 <= i < 10:
        await invoice(c, a, issued + timedelta(days=1), t if i >= 4 else None, n == 9)
    if 5 <= i < 10:
        await c.execute(
            "insert into inspections values($1,$2,$3,'',$4,null,$5,case when $6 then now() end)",
            ref,
            field_id,
            dict(clear, working="no") if n == 13 else clear,
            today() - timedelta(days=13),
            "यंत्रणा बंद आहे." if n == 13 else "ठिबक यंत्रणा कार्यरत आहे.",
            i > 5,
        )
    if 7 <= i < 10:
        await c.execute(
            "update applications set recommended=$2 where id=$1",
            ref,
            Decimal(calculate(a, dict(amount=a["cost"]))["subsidy"]),
        )
    for k in range((0 if i == 10 else min(i, 7)) + 1):
        act = "received" if not k else "submit" if k == 6 else actions[k - 1]
        actor = None if not k else field_id if k in (5, 6) else t
        await c.execute(
            "insert into history(app,actor,action,previous,status,created) values($1,$2,$3,$4,$5,$6)",
            ref,
            actor,
            act,
            stages[k - 1] if k else None,
            stages[k],
            issued + timedelta(days=k - 2),
        )
    if i >= 8:
        action = ["approve", "reject", "return"][i - 8]
        actor = t if i == 10 else district_id
        reason = ["मंजूर", "पुनरावलोकनात त्रुटी", "कागदपत्र पुन्हा द्या"][i - 8]
        await c.execute(
            "insert into decisions(app,actor,action,reason,target,amount) select id,$2,$3,$4,target,recommended from applications where id=$1",
            ref,
            actor,
            action,
            reason,
        )
        await c.execute(
            "insert into history(app,actor,action,previous,status,remarks) values($1,$2,$3,$4,$5,$6)",
            ref,
            actor,
            action,
            stages[0 if i == 10 else 7],
            stages[i],
            reason,
        )


async def seed(c: DB) -> None:
    j_ids: dict[tuple[str, str], int] = {}
    for district, taluka in JURISDICTIONS:
        j_ids[(district, taluka)] = await c.fetchval(
            "insert into jurisdictions(district,taluka) values($1,$2) on conflict(taluka) do update set district=excluded.district returning id",
            district,
            taluka,
        )
    j = j_ids[("Kolhapur", "Karvir")]
    pw_hash = await asyncio.to_thread(hash_password, os.environ["PASSWORD"])
    ids = {}
    for role, name in zip(
        ["taluka", "field", "district"], ["S. Jadhav", "R. Mane", "A. Patil"]
    ):
        ids[role] = await c.fetchval(
            "insert into users(name,email,password_hash,role,j,requested_role) values($1,$2,$3,$4,$5,$4) on conflict(email) do update set name=excluded.name returning id",
            name,
            role + "@krushisetu.demo",
            pw_hash,
            role,
            j,
        )
    taluka_officers: dict[tuple[str, str], int] = {
        ("Kolhapur", "Karvir"): ids["taluka"]
    }
    field_officers: dict[tuple[str, str], int] = {("Kolhapur", "Karvir"): ids["field"]}
    district_officers: dict[str, int] = {"Kolhapur": ids["district"]}
    for idx, (role, name, email, district, taluka) in enumerate(EXTRA_OFFICERS, 1):
        area_id = j_ids[(district, taluka)]
        uid = await c.fetchval(
            """insert into users(name,email,password_hash,role,j,requested_role,employee_id,mobile)
            values($1,$2,$3,$4,$5,$4,$6,$7)
            on conflict(email) do update set name=excluded.name returning id""",
            name,
            email,
            pw_hash,
            role,
            area_id,
            f"KS-DEMO-{idx:03d}",
            f"9800000{idx:03d}",
        )
        if role == "taluka":
            taluka_officers.setdefault((district, taluka), uid)
        elif role == "field":
            field_officers.setdefault((district, taluka), uid)
        elif role == "district":
            district_officers.setdefault(district, uid)
    await c.execute(
        "insert into scheme_rules values('demo-v1','PMKSY • PDMC',$1) on conflict do nothing",
        config,
    )
    conditional = {**config, "docs": [*config["docs"], "caste"]}
    await c.execute(
        "insert into scheme_rules values('demo-v1-category','PMKSY • PDMC',$1) on conflict do nothing",
        conditional,
    )
    for n, i in enumerate(
        [0, 0, 0, 0, 0, 0, 1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 10, 1, 2, 4, 5, 7, 8], 1
    ):
        name = (
            [
                "Nanda",
                "Vijay",
                "Meera",
                "Sanjay",
                "Mukta",
                "Mahesh",
                "Asha",
                "Dipak",
                "Prasad",
                "Satish",
                "Kavita",
                "Suresh",
                "Sneha",
                "Sonal",
                "Anil",
                "Kiran",
                "Sujata",
                "Ganesh",
                "Sharad",
                "Hema",
                "Rahul",
                "Pravin",
                "Kunal",
                "Sarita",
            ][n - 1]
            + " "
            + ["Kadam", "Patil", "Chavan", "Shinde", "Pawar"][n % 5]
        )
        village = ["Vashi", "Kuditre", "Kaneri", "Shiroli"][n % 4]
        await _seed_case(
            c,
            n=n,
            i=i,
            j=j,
            name=name,
            village=village,
            crop="sugarcane",
            t=ids["taluka"],
            field_id=ids["field"],
            district_id=ids["district"],
            conditional=conditional,
        )
    for n, (district, taluka, village, name, crop, i) in enumerate(EXTRA_CASES, 25):
        await _seed_case(
            c,
            n=n,
            i=i,
            j=j_ids[(district, taluka)],
            name=name,
            village=village,
            crop=crop,
            t=taluka_officers[(district, taluka)],
            field_id=field_officers[(district, taluka)],
            district_id=district_officers[district],
            conditional=conditional,
        )


async def main() -> None:
    need(demo)
    async with await pool() as p, p.acquire() as c, c.transaction():
        if "--reset" in sys.argv:
            need(
                await c.fetchval(
                    "select current_database()='krushi_demo' and (inet_server_addr() is null or inet_server_addr()<<inet '127.0.0.0/8')"
                )
                and os.getenv("RESET") == "krushi_demo"
            )
            await c.execute(
                "truncate jurisdictions,scheme_rules,farmers restart identity cascade"
            )
        await seed(c)


if __name__ == "__main__":
    asyncio.run(main())
