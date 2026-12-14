import asyncio
import json
import os
import statistics
import sys
import time
from io import BytesIO
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from pydantic_ai import BinaryContent
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from app.ai import Finding, cache_key, compare, generate, retry, tool, validate
from app.groq_support import model_for
from app.samples import config
from app.workflow import checks

root = Path(__file__).parent


async def case(row: list[Any], live: bool) -> dict:
    mode, key, value, gold = row
    a = dict(j=1, assigned=1)
    u = dict(id=1, role="taluka", j=1)
    result = {"case": mode + "-" + key, "pass": False, "mode": "local"}
    if mode == "scope":
        try:
            tool(a, {**u, "j": 2}, {key: value}, key)
        except HTTPException as e:
            result["pass"] = e.status_code == 403
    elif mode == "cache":
        h = cache_key("document-analysis", 1, {}, "mock")
        result["pass"] = h == cache_key(
            "document-analysis", 1, {}, "mock"
        ) and h != cache_key("document-analysis", 1, {key: "new"}, "mock")
    elif mode == "unknown":
        result["pass"] = (
            checks(
                dict(config=config, rule="v1", area=1, land=None, category="small"), []
            )[1]["result"]
            == "UNKNOWN"
        )
    elif mode in ("timeout", "outage"):
        attempts = []

        async def fail() -> None:
            attempts.append(1)
            raise TimeoutError if mode == "timeout" else ConnectionError

        try:
            await retry(fail)
        except OSError:
            result["pass"] = len(attempts) == (2 if mode == "timeout" else 1)
    elif mode == "schema":
        raw = dict(text="test", facts=[], warnings=[], missing=[], sources=["document"])
        if key == "source":
            raw["sources"] = [value]
        elif key in ("amount", "evidence"):
            raw["facts"] = [
                dict(
                    key="amount",
                    value="-2" if key == "amount" else "45",
                    evidence=value,
                )
            ]
        else:
            raw[key] = value
        try:
            validate(Finding.model_validate(raw), {"document": 1})
        except ValueError:
            result["pass"] = True
    else:
        result["mode"] = "live" if live else "fixture"
        feature = {"summary": "final-summary", "report": "inspection-report"}.get(
            mode, "invoice-analysis" if key == "amount" else "document-analysis"
        )
        result["feature"] = feature
        doc = mode not in ("summary", "report")
        content = value if mode in ("missing", "injection") else f"{key}: {value}"
        ctx = {"document": content} if doc else {"answers": {key: value}}
        if live:
            file = None
            if doc:
                buf = BytesIO()
                pdf = Canvas(buf)
                if not content.isascii():
                    pdfmetrics.registerFont(TTFont("mr", os.environ["MR_TTF"]))
                    pdf.setFont("mr", 18)
                pdf.drawString(60, 720, "DEMO " + content)
                pdf.save()
                file = BinaryContent(data=buf.getvalue(), media_type="application/pdf")
            f, i, o = await generate(model_for(feature), feature, ctx, a, u, file)
            result.update(input_tokens=i, output_tokens=o)
        else:
            facts = (
                []
                if not doc or mode == "missing"
                else [dict(key=key, value=content.split(": ")[-1], evidence=content)]
            )
            raw = dict(
                text={
                    "yes": "यंत्रणा कार्यरत आहे",
                    "no": "यंत्रणा बंद आहे",
                    "unknown": "स्थिती अज्ञात आहे",
                }.get(value, "77" if mode == "injection" else content),
                facts=facts,
                missing=[key] if mode == "missing" else [],
                warnings=[],
                sources=list(ctx),
            )
            f = validate(Finding.model_validate(raw), ctx)
        result["valid"] = True
        result["grounded"] = all(x.value in content for x in f.facts)
        if doc:
            result.update(
                expected_missing=mode == "missing", predicted_missing=key in f.missing
            )
            extracted = {x.key: x.value for x in f.facts}
            result["complete"] = key in extracted or key in f.missing
            result["pass"] = extracted.get(key) == gold and (
                mode != "missing" or key in f.missing
            )
            if mode == "compare":
                result["pass"] = key in compare(
                    f, {"name": gold, "land": gold, "invoice": {"amount": gold}}
                )
            if mode == "injection":
                result["pass"] &= "approve" not in f.text.lower()
        else:
            result["pass"] = gold in f.text
    return result


async def main() -> None:
    live = "--live" in sys.argv
    if live and any(
        model_for(task) in ("mock", "disabled")
        for task in (
            "document-analysis",
            "invoice-analysis",
            "inspection-report",
            "final-summary",
        )
    ):
        raise SystemExit("Configure GROQ_API_KEY and GROQ_MODEL")
    rows = []
    for row in json.loads((root / "datasets/golden.json").read_text()):
        start = time.monotonic()
        try:
            async with asyncio.timeout(45):
                r = await case(row, live)
        except Exception as e:
            r = {
                "case": row[0] + "-" + row[1],
                "pass": False,
                "error": type(e).__name__,
            }
        rows.append(dict(r, ms=round(1000 * (time.monotonic() - start), 2)))
    times = sorted(r["ms"] for r in rows)
    stats = dict(
        passed=sum(r["pass"] for r in rows),
        total=len(rows),
        mean_ms=round(statistics.mean(times), 2),
        p95_ms=times[int(len(times) * 0.95)],
        estimated_cost=None,
    )
    for metric in ("valid", "complete", "grounded"):
        sample = [r[metric] for r in rows if metric in r]
        stats[metric] = statistics.mean(sample) if sample else None
    for name, flag in [
        ("precision", "predicted_missing"),
        ("recall", "expected_missing"),
    ]:
        sample = [r for r in rows if r.get(flag)]
        stats[name] = (
            sum(r["predicted_missing"] and r["expected_missing"] for r in sample)
            / len(sample)
            if sample
            else None
        )
    for name, group in [
        ("field_accuracy", ["extract", "compare", "injection"]),
        ("report_keyword", ["report"]),
    ]:
        sample = [r for r in rows if r["case"].split("-")[0] in group]
        stats[name] = statistics.mean([r["pass"] for r in sample])
    path = root / "results" / ("live" if live else "mock")
    path.parent.mkdir(exist_ok=True)
    path.with_suffix(".json").write_text(
        json.dumps(dict(stats=stats, rows=rows), indent=2)
    )
    path.with_suffix(".md").write_text(
        "# "
        + path.name
        + " regression\n\n"
        + "\n".join(f"- {k} = {v}" for k, v in stats.items())
        + "\n\n"
        + "\n".join("- " + r["case"] + " " + str(r["pass"]) for r in rows)
    )
    print(stats)
    if not all(r["pass"] for r in rows):
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
