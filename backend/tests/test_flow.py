import os
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.ai import cache_key
from app.main import app
from app.samples import clear, config
from app.storage import validate
from app.workflow import allowed, calculate, checks, priority, stages, today


def test_rules():
    a = dict(
        j=1,
        assigned=2,
        land=None,
        area=Decimal(1),
        category="small",
        cost=Decimal("50000.50"),
        config=config,
        rule="v1",
    )
    assert not allowed(a, dict(j=2, id=1, role="district"))
    assert not allowed(a, dict(j=1, id=3, role="field"))
    district = dict(j=2, id=1, role="district", district="Demo")
    assert allowed(dict(a, district="Demo"), district)
    assert not allowed(dict(a, district="Other"), district)
    assert not allowed(a, dict(j=1, id=2, role="admin"))
    assert checks(a, [])[1]["result"] == "UNKNOWN"
    assert calculate(a, dict(amount=Decimal(60000)))["subsidy"] == "27500.28"
    assert cache_key("a", 1, {}, "m") != cache_key("a", 2, {}, "m")
    with pytest.raises(HTTPException):
        validate(b"fake", "image/png")
    from datetime import UTC, datetime

    assert priority(
        dict(status=stages[2], deadline=today(), updated=datetime.now(UTC))
    )["urgent"]


def test_lifecycle(monkeypatch):
    assert "krushi_test" in os.environ["DATABASE_URL"]
    with TestClient(app, headers={"x-ks": "1"}) as client:

        def call(path, body=None, expected=200, method="POST"):
            r = client.request(
                method if body is not None else "GET", "/api/v1/" + path, json=body
            )
            assert r.status_code == expected, (path, r.status_code, r.text)
            return r.json()

        def login(role):
            call(
                "auth/login",
                dict(email=role + "@krushisetu.demo", password=os.environ["PASSWORD"]),
            )
            call("auth/refresh", {})
            assert call("auth/me")["role"] == role

        login("taluka")
        assert call("applications?q=1001")["total"] == 1
        path = "applications/KS-1001"

        def action(key, code=200, **kw):
            data = dict(version=call(path)["version"], confirm=True, **kw)
            return call(
                ("demo/" if key in ("resubmit", "submit-installation") else "")
                + path
                + "/"
                + key,
                data,
                code,
            )

        action("approve", 409)
        action("confirm-verification", 422)
        action("ai/eligibility-explanation", 503)
        monkeypatch.setenv("AI_MODEL", "mock")
        assert action("ai/eligibility-explanation")["model"] == "mock"
        assert action("ai/eligibility-explanation")["model"] == "mock"
        for d in call(path)["documents"]:
            preview = client.get("/api/v1/documents/" + d["id"] + "/preview")
            assert preview.content.startswith(b"%PDF")
            if d["kind"] == "7-12":
                call(
                    "documents/" + d["id"] + "/verification",
                    dict(
                        version=call(path)["version"],
                        confirm=True,
                        state="verified",
                        fields={"owner": "wrong"},
                    ),
                    422,
                    "PATCH",
                )
                assert call(path)["version"] == 1
                response = client.post(
                    "/api/v1/" + path + "/documents",
                    params={"kind": d["kind"], "version": call(path)["version"]},
                    files={
                        "file": (
                            "Synthetic Evidence.pdf",
                            preview.content,
                            "application/pdf",
                        )
                    },
                )
                assert response.status_code == 200
                saved = next(
                    item for item in call(path)["documents"] if item["id"] == d["id"]
                )
                assert saved["filename"] == "Synthetic Evidence.pdf"
                assert saved["state"] == "pending"
                blocked = client.post(
                    "/api/v1/" + path + "/confirm-verification",
                    json={"version": call(path)["version"], "confirm": True},
                )
                assert blocked.status_code == 422
                assert blocked.json()["detail"] == "verificationIncomplete"
            call(
                "documents/" + d["id"] + "/verification",
                dict(version=call(path)["version"], confirm=True, state="verified"),
                method="PATCH",
            )
        action("confirm-verification")
        v = call(path)["version"]
        with ThreadPoolExecutor(2) as executor:
            results = list(
                executor.map(
                    lambda _: (
                        client.post(
                            "/api/v1/" + path + "/pre-sanction",
                            json=dict(version=v, confirm=True, remarks="OK"),
                        ).status_code
                    ),
                    range(2),
                )
            )
        assert sorted(results) == [200, 409]
        action("submit-installation")
        action("verify-invoice", 422, assigned=call(path)["staff"][0]["id"])
        assert call(path)["assigned"] is None
        d = next(x for x in call(path)["documents"] if x["kind"] == "invoice")
        call(
            "documents/" + d["id"] + "/verification",
            dict(version=call(path)["version"], confirm=True, state="verified"),
            method="PATCH",
        )
        action("verify-invoice", assigned=call(path)["staff"][0]["id"])
        login("field")
        call("applications/KS-1002", expected=403)
        action("ai/inspection-report", 403)
        action("start")
        action("ai/inspection-report", 422)
        action("ai/inspection-report", 422, answers={"invalid": "yes"})
        assert action("ai/inspection-report", answers={"water": "unknown"})[
            "requires_human_review"
        ]
        action("draft", answers=clear)
        from io import BytesIO

        from PIL import Image

        data = BytesIO()
        Image.new("RGB", (4, 4)).save(data, "PNG")
        upload = client.post(
            "/api/v1/" + path + "/inspection/photos",
            params={"version": call(path)["version"]},
            files={"file": ("test.png", data.getvalue(), "image/png")},
        )
        assert upload.status_code == 200 and len(call(path)["photos"]) == 1
        assert action("ai/inspection-report", answers=clear)["requires_human_review"]
        action("submit", answers=clear, visited=str(today()), report="पूर्ण")
        action("approve", 403)
        login("taluka")
        action("recommend")
        login("district")
        action("reject", 422)
        action("return", target=stages[6], remarks="review")
        login("taluka")
        action("resubmit")
        action("recommend")
        login("district")
        action("approve")
        assert call(path)["status"] == "APPROVED"
        assert sum(h["action"] == "pre-sanction" for h in call(path)["history"]) == 1
        path = "applications/KS-1015"
        action("reject", remarks="invalid")
        assert call(path)["status"] == "REJECTED"
        call("auth/logout", {})
        call("auth/me", expected=401)


def test_agent_sdk():
    import asyncio

    from pydantic_ai.models.test import TestModel

    from app.ai import generate

    model = TestModel(
        call_tools=[],
        custom_output_args=dict(
            text="तपासणी", missing=[], warnings=[], sources=["answers"]
        ),
    )
    finding, inputs, outputs = asyncio.run(
        generate(
            model,
            "inspection-report",
            {"answers": clear},
            {"j": 1},
            {"role": "taluka", "j": 1},
        )
    )
    assert finding.requires_human_review and inputs and outputs


def test_final_summary_allows_reading_all_sections():
    import asyncio

    from pydantic_ai.models.test import TestModel

    from app.ai import generate

    sections = {
        "checks": [],
        "proposal": {"area": "1", "cost": "71200"},
        "inspection": {"observations": "OK"},
        "calculation": {"subsidy": "33000"},
        "invoice": {"amount": "71200"},
        "pre": {"remarks": "Demo"},
        "history": ["received", "recommend"],
    }
    model = TestModel(
        call_tools=[],
        custom_output_args=dict(
            text="Summary complete.",
            missing=[],
            warnings=[],
            sources=list(sections),
        ),
    )
    finding, _, _ = asyncio.run(
        generate(
            model,
            "final-summary",
            sections,
            {"j": 1, "district": "Pune"},
            {"role": "district", "j": 1, "district": "Pune"},
        )
    )
    assert finding.requires_human_review
    assert set(finding.sources) == set(sections)


def test_signup_and_legacy_upgrade(monkeypatch):
    import asyncio

    from argon2 import PasswordHasher

    from app.db import pool
    from app.main import attempts

    assert "krushi_test" in os.environ["DATABASE_URL"]
    attempts.clear()
    from app.bootstrap_admin import bootstrap
    from app.main import Signup

    admin = dict(
        name="Demo Administrator",
        email="admin@krushisetu.demo",
        password="Demo-admin-123",
    )
    asyncio.run(bootstrap(Signup(**admin)))
    data = {
        "requested_role": "field",
        "employee_id": "ABC123",
        "mobile": "9000000000",
        "jurisdiction": 1,
        "email": "NewField@krushisetu.demo",
        "name": "Demo Reviewer",
        "password": "Demo-review-123",
    }

    async def password_hash(replacement: str | None = None) -> str:
        async with await pool() as p:
            if replacement:
                await p.execute(
                    "update users set password_hash=$1 where email=$2",
                    replacement,
                    data["email"].lower(),
                )
            return await p.fetchval(
                "select password_hash from users where email=$1", data["email"].lower()
            )

    with TestClient(app, headers={"x-ks": "1"}) as client:
        url = "/api/v1/auth/signup"
        for invalid in (
            {"role": "district"},
            {"requested_role": "admin"},
            {"mobile": "1234"},
            {"employee_id": " "},
            {"j": 2},
            {"name": " "},
            {"password": "short"},
            {"password": "lowercase1!"},
            {"password": "UPPERCASE1!"},
            {"password": "NoNumbers!"},
            {"password": "NoSpecial1 "},
            {"password": "क" * 25},
            {"email": "bad"},
        ):
            assert client.post(url, json={**data, **invalid}).status_code == 422
        assert client.post(url, json=data).status_code == 201
        login = "/api/v1/auth/login"
        users = "/api/v1/admin/users"
        assert client.get("/api/v1/auth/me").status_code == 401
        assert client.post(login, json=data).json()["detail"]["status"] == "pending"
        assert client.post(login, json=admin).status_code == 200
        assert client.get("/api/v1/applications").status_code == 403
        account = client.get(users).json()["users"][0]
        assert account["role"] is None and account["account_status"] == "pending"
        path = users + "/" + str(account["id"])
        grant = dict(version=1, action="approve", role="field", jurisdiction=1)
        assert client.patch(path, json=grant).status_code == 200
        assert client.patch(path, json=grant).status_code == 409
        assert client.get(path + "/history").json()[0]["action"] == "approve"
        assert (
            client.patch(
                users + "/" + str(client.get("/api/v1/auth/me").json()["id"]),
                json=grant,
            ).status_code
            == 403
        )
        admin_cookies = dict(client.cookies)
        assert client.post(login, json=data).status_code == 200
        assert client.get(users).status_code == 403
        assert client.get("/api/v1/auth/me").json()["role"] == "field"
        assert client.get("/api/v1/applications").json()["total"] == 0
        assert client.get("/api/v1/applications/KS-1001").status_code == 403
        original = asyncio.run(password_hash())
        assert original.startswith("$2b$12$")
        assert (
            client.post(url, json={**data, "email": data["email"].lower()}).status_code
            == 409
        )
        client.post("/api/v1/auth/logout")
        login = "/api/v1/auth/login"
        assert client.post(login, json=data).status_code == 200
        legacy = asyncio.run(password_hash(PasswordHasher().hash(data["password"])))
        assert client.post(login, json={**data, "password": "wrong"}).status_code == 401
        assert asyncio.run(password_hash()) == legacy
        assert client.post(login, json=data).status_code == 200
        assert asyncio.run(password_hash()).startswith("$2b$12$")
        officer_cookies = dict(client.cookies)
        client.cookies.clear()
        client.cookies.update(admin_cookies)
        assert (
            client.patch(path, json=dict(action="deactivate", version=2)).status_code
            == 200
        )
        assert (
            client.patch(path, json=dict(action="activate", version=3)).status_code
            == 200
        )
        assert (
            client.patch(
                path,
                json=dict(action="update", version=4, role="district", jurisdiction=1),
            ).status_code
            == 200
        )
        assert (
            client.post(
                users,
                json={
                    **data,
                    "requested_role": "taluka",
                    "employee_id": "EMP999",
                    "email": "demo2@krushisetu.demo",
                },
            ).status_code
            == 201
        )
        client.cookies.clear()
        client.cookies.update(officer_cookies)
        assert client.get("/api/v1/auth/me").status_code == 401
        assert client.post("/api/v1/auth/refresh").status_code == 401
        denied = {
            **data,
            "employee_id": "EMP101",
            "email": "denied@krushisetu.demo",
            "requested_role": "district",
        }
        assert client.post(url, json=denied).status_code == 201
        client.cookies.clear()
        client.cookies.update(admin_cookies)
        rejected_path = users + "/" + str(client.get(users).json()["users"][0]["id"])
        reject = dict(version=1, action="reject", reason="Verify employee ID")
        assert (
            client.patch(rejected_path, json={**reject, "reason": " "}).status_code
            == 422
        )
        assert client.patch(rejected_path, json=reject).status_code == 200
        assert client.patch(rejected_path, json=grant).status_code == 409
        client.cookies.clear()
        assert client.post(login, json=denied).json()["detail"] == dict(
            status="rejected", reason=reject["reason"]
        )
        assert (
            client.post(login, json={**denied, "password": "wrong"}).status_code == 401
        )

        async def add_areas() -> None:
            async with await pool() as db:
                for tag, district in (("North", "Kolhapur"), ("South", "Other")):
                    area = await db.fetchval(
                        "insert into jurisdictions(district,taluka) values($1,$2) returning id",
                        district,
                        tag,
                    )
                    await db.execute(
                        """insert into applications(id,j,farmer,rule,status,created)
                        select $1,$2,farmer,rule,'DOCUMENT_VERIFICATION',created from applications limit 1""",
                        tag,
                        area,
                    )

        asyncio.run(add_areas())
        assert client.post(login, json=data).status_code == 200
        assert client.get("/api/v1/applications/North").status_code == 200
        assert client.get("/api/v1/applications/South").status_code == 403
        assert client.get("/api/v1/applications").json()["total"] == 25
        assert (
            client.post(
                login, json={**data, "email": "demo2@krushisetu.demo"}
            ).status_code
            == 200
        )
        assert client.get("/api/v1/applications/North").status_code == 403
        assert client.get("/api/v1/applications").json()["total"] == 24
        monkeypatch.setattr("app.main.demo", False)
        assert client.post(url, json=data).status_code == 403


def test_account_validation() -> None:
    from pydantic import ValidationError

    from app.main import Login, Signup

    details = dict(
        name="  माया   पाटील ",
        email=" test@krushisetu.demo ",
        password="Aa1!xy" + "क" * 22,
    )
    assert Signup(**details).name == "माया पाटील"
    for change in [
        {"name": "1234"},
        {"name": "A."},
        {"name": "Test!"},
        {"password": "क" * 25},
        {"password": " " * 10},
        {"email": "person <test@krushisetu.demo>"},
    ]:
        with pytest.raises(ValidationError):
            Signup(**{**details, **change})
    assert Login(email=details["email"], password=" legacy ").password == " legacy "
    with pytest.raises(ValidationError):
        Login(email=details["email"], password="  ")


def test_multi_district_seed_integrity() -> None:
    from app.samples import EXTRA_CASES, EXTRA_OFFICERS, JURISDICTIONS

    assert JURISDICTIONS[0] == ("Kolhapur", "Karvir")
    talukas = [taluka for _, taluka in JURISDICTIONS]
    assert len(talukas) == len(set(talukas))
    areas = set(JURISDICTIONS)
    districts = {district for district, _ in JURISDICTIONS}
    assert districts >= {"Kolhapur", "Pune", "Satara", "Sangli", "Solapur", "Nashik"}
    taluka_roles = {
        (district, taluka)
        for role, _, _, district, taluka in EXTRA_OFFICERS
        if role == "taluka"
    }
    field_roles = {
        (district, taluka)
        for role, _, _, district, taluka in EXTRA_OFFICERS
        if role == "field"
    }
    district_roles = {
        district for role, _, _, district, _ in EXTRA_OFFICERS if role == "district"
    }
    for role, _, email, district, taluka in EXTRA_OFFICERS:
        assert (district, taluka) in areas
        assert email.endswith("@krushisetu.demo")
        assert role in ("taluka", "field", "district")
    for district, taluka, _, _, _, _ in EXTRA_CASES:
        assert district != "Kolhapur"
        assert (district, taluka) in areas
        assert (district, taluka) in taluka_roles
        assert (district, taluka) in field_roles
        assert district in district_roles


def test_multi_district_seed_scoping() -> None:
    assert "krushi_test" in os.environ["DATABASE_URL"]
    with TestClient(app, headers={"x-ks": "1"}) as client:
        locations = client.get("/api/v1/auth/config").json()["locations"]
        assert any(
            loc["id"] == 1
            and loc["district"] == "Kolhapur"
            and loc["taluka"] == "Karvir"
            for loc in locations
        )
        assert {loc["district"] for loc in locations} >= {
            "Kolhapur",
            "Pune",
            "Satara",
            "Sangli",
            "Solapur",
            "Nashik",
        }
        client.post(
            "/api/v1/auth/login",
            json=dict(
                email="district.pune@krushisetu.demo",
                password=os.environ["PASSWORD"],
            ),
        )
        pune_apps = client.get("/api/v1/applications").json()
        assert pune_apps["total"] == 5
        assert client.get("/api/v1/applications/KS-1001").status_code == 403
        client.post(
            "/api/v1/auth/login",
            json=dict(
                email="taluka.baramati@krushisetu.demo",
                password=os.environ["PASSWORD"],
            ),
        )
        baramati_apps = client.get("/api/v1/applications").json()
        assert baramati_apps["total"] == 3
        ks_1026 = client.get("/api/v1/applications/KS-1026").json()
        assert len(ks_1026["staff"]) == 2


def test_live_configuration() -> None:
    assert "krushi_test" in os.environ["DATABASE_URL"]
    with TestClient(app, headers={"x-ks": "1"}) as client:
        root = "/api/v1/"

        def login(email: str, password: str) -> None:
            assert (
                client.post(
                    root + "auth/login", json={"email": email, "password": password}
                ).status_code
                == 200
            )

        login("admin@krushisetu.demo", "Demo-admin-123")
        assert (
            client.post(
                root + "admin/locations",
                json={"district": "Demo District", "taluka": "Demo Taluka"},
            ).status_code
            == 201
        )
        config = client.get(root + "admin/configuration").json()
        added = next(
            loc for loc in config["locations"] if loc["taluka"] == "Demo Taluka"
        )
        path = root + "admin/locations/" + str(added["id"])
        pause = {"version": added["version"], "enabled": False}
        assert client.patch(path, json=pause).status_code == 200
        assert client.patch(path, json=pause).status_code == 409
        assert added["id"] not in [
            loc["id"] for loc in client.get(root + "auth/config").json()["locations"]
        ]
        publish = {
            "base": "demo-v1",
            "version": "test-settings",
            "scheme": "Synthetic Scheme",
            "source": "https://example.test/rules",
            "days": 20,
            "max_area": "2.5",
            "cap": "45000",
            "small_rate": 50,
            "other_rate": 40,
            "pending_days": 1,
            "due_days": 3,
            "docs": ["identity"],
            "questions": ["discrepancy"],
            "labels": {"DOCUMENT_VERIFICATION": {"en": "Review synthetic records"}},
        }
        assert client.post(root + "admin/schemes", json=publish).status_code == 201
        assert client.post(root + "admin/schemes", json=publish).status_code == 409

        login("field@krushisetu.demo", os.environ["PASSWORD"])
        assert client.get(root + "admin/configuration").status_code == 403
        assert (
            client.post(
                root + "applications",
                json={
                    "name": "Demo Applicant",
                    "village": "Demo Village",
                    "crop": "Demo Crop",
                    "survey": "A1",
                    "category": "small",
                    "rule": "test-settings",
                    "land": "2",
                    "area": "1",
                    "cost": "10000",
                },
            ).status_code
            == 403
        )

        login("taluka@krushisetu.demo", os.environ["PASSWORD"])
        user = client.get(root + "auth/me").json()
        prefs = {
            "version": user["preference_version"],
            "language": "en",
            "reminders": False,
        }
        assert client.patch(root + "auth/preferences", json=prefs).status_code == 200
        assert client.patch(root + "auth/preferences", json=prefs).status_code == 409
        assert client.get(root + "auth/me").json()["language"] == "en"
        assert client.get(root + "dashboard/summary").json()["reminders"] == []
        result = client.post(
            root + "applications",
            json={
                "name": "Demo Applicant",
                "village": "Demo Village",
                "crop": "Demo Crop",
                "survey": "A1",
                "category": "small",
                "rule": "test-settings",
                "land": "2",
                "area": "1",
                "cost": "10000",
            },
        )
        assert result.status_code == 201, result.text
        case = client.get(root + "applications/" + result.json()["id"]).json()
        assert case["status"] == stages[0]
        assert case["config"]["docs"] == ["identity"]
        assert case["officer_intake"]
        ref = root + "applications/" + result.json()["id"]
        assert (
            client.post(
                ref + "/confirm-verification", json={"version": 1, "confirm": True}
            ).status_code
            == 422
        )

        async def install_fixture() -> None:
            from app.db import pool

            async with await pool() as db:
                await db.execute(
                    "update applications set status=$2, deadline=$3 where id=$1",
                    case["id"],
                    stages[2],
                    today(),
                )
                await db.execute(
                    """insert into pre_sanctions(app,actor,issued) values($1,$2,$3)""",
                    case["id"],
                    user["id"],
                    today(),
                )
                await db.execute(
                    """insert into documents(app,kind,key) values($1,'invoice','demo-fixture')""",
                    case["id"],
                )

        import asyncio

        asyncio.run(install_fixture())
        assert client.get(ref).json()["actions"] == ["receiveInvoice"]
        body = {
            "version": 1,
            "confirm": True,
            "invoice_number": "DEMO001",
            "invoice_dealer": "Demo Dealer",
            "invoice_issued": today().isoformat(),
            "invoice_amount": "3000",
        }
        assert (
            client.post(
                ref + "/receiveInvoice", json={**body, "version": 2}
            ).status_code
            == 409
        )
        assert client.post(ref + "/receiveInvoice", json=body).status_code == 200
        assert client.get(ref).json()["invoice"]["number"] == "DEMO001"

        assert case["progress"][0]["labels"]["en"] == "Review synthetic records"
        assert (
            client.get(root + "applications/KS-1001")
            .json()["rule"]
            .startswith("demo-v1")
        )
