import asyncio
import json
from io import BytesIO

import httpx
import pytest
from pydantic_ai import BinaryContent
from pydantic_ai.models.groq import GroqModel
from pydantic_ai.providers.groq import GroqProvider
from reportlab.pdfgen.canvas import Canvas

from app.ai import generate
from app.groq_support import images, model_for


def test_groq_routing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_MODEL", "qwen/qwen3.8-27b")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setenv("GOOGLE_API_KEY", "unused")
    assert model_for("final-summary") == "disabled"
    monkeypatch.setenv("GROQ_API_KEY", "test")
    assert model_for("final-summary") == "groq:qwen/qwen3.8-27b"
    monkeypatch.setenv("AI_MODEL", "openai:other")
    assert model_for("final-summary") == "disabled"


def sample(pages: int) -> BinaryContent:
    buf = BytesIO()
    pdf = Canvas(buf)
    for i in range(pages):
        pdf.drawString(20, 400, f"DEMO {i}")
        pdf.showPage()
    pdf.save()
    return BinaryContent(data=buf.getvalue(), media_type="application/pdf")


def test_groq_request() -> None:
    assert len(images(sample(10))) == 3

    def respond(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        assert req.url.host == "api.groq.com"
        assert body["messages"][-1]["content"][1]["image_url"]["url"].startswith(
            "data:image/jpeg;base64,"
        )
        fn = next(
            t["function"]["name"]
            for t in body["tools"]
            if t["function"]["name"] != "get_record"
        )
        answer = dict(
            text="नमुना", facts=[], warnings=[], missing=[], sources=["document"]
        )
        call = dict(
            id="call_1",
            type="function",
            function=dict(name=fn, arguments=json.dumps(answer)),
        )
        return httpx.Response(
            200,
            json=dict(
                id="demo",
                model=body["model"],
                created=1,
                object="chat.completion",
                choices=[
                    dict(
                        index=0,
                        finish_reason="tool_calls",
                        message=dict(role="assistant", tool_calls=[call]),
                    )
                ],
                usage=dict(prompt_tokens=12, completion_tokens=20, total_tokens=32),
            ),
        )

    async def check() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GroqModel(
                "qwen/qwen3.8-27b",
                provider=GroqProvider(api_key="test", http_client=client),
            )
            result, i, o = await generate(
                model, "document-analysis", {"document": {}}, {}, {}, sample(1)
            )
            assert result.requires_human_review and (i, o) == (12, 20)

    asyncio.run(check())


def test_eligibility_output_is_separate_from_document_extraction() -> None:
    from pydantic_ai.models.test import TestModel

    model = TestModel(
        call_tools=[],
        custom_output_args={
            "text": "The area check passed. The identity document awaits review.",
            "missing": [],
            "warnings": ["Review identity evidence."],
        },
    )
    ctx = {
        "checks": [{"id": "identity", "result": "UNKNOWN", "evidence": "pending"}],
        "proposal": {"area": "1"},
    }
    finding, _, _ = asyncio.run(
        generate(model, "eligibility-explanation", ctx, {}, {}, language="en")
    )
    assert finding.sources == ["checks", "proposal"]
    assert finding.text and finding.requires_human_review and not finding.facts
