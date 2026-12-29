"""The AI reader, through the real SDK with a simulated network. Nothing is sent out."""

from __future__ import annotations

import asyncio
import json
import logging

import anthropic
import httpx2
import pytest
from fastapi.testclient import TestClient

from app import ai_reader
from app.ai_reader import AIReader, build_schema, get_ai_reader
from app.engine import load_graph
from app.main import app

TEXT = "Heavy feeling in my chest and down my arm, no fever, and my ears are ringing"


def reading(**changes):
    base = dict(
        region_id="chest_wall", region_sure=True, findings=[], onset=None, duration=None,
        side=None, not_covered=[],
    )
    return {**base, **changes}


def finding(tag, status="present"):
    return {"tag": tag, "status": status}


def message(body, stop_reason="end_turn"):
    text = body if isinstance(body, str) else json.dumps(body)
    return httpx2.Response(
        200,
        json={
            "id": "msg_test", "type": "message", "role": "assistant", "model": "test",
            "content": [{"type": "text", "text": text}] if text else [],
            "stop_reason": stop_reason, "stop_sequence": None,
            "usage": {"input_tokens": 10, "output_tokens": 5},
        },
    )


@pytest.fixture
def ask():
    """ask(reply, ...) posts text to the API while the model answers with `reply`."""
    sent: list[dict] = []

    def run(reply, text=TEXT, use_ai=True, limit=100, times=1):
        async def handler(request):
            sent.append(json.loads(request.content))
            if isinstance(reply, Exception):
                raise reply
            return await reply() if callable(reply) else reply

        reader = AIReader(
            anthropic.AsyncAnthropic(
                api_key="test", max_retries=0,
                http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
            ),
            model="test-model",
            daily_limit=limit,
        )
        app.dependency_overrides[get_ai_reader] = lambda: reader
        with TestClient(app) as client:
            for _ in range(times):
                res = client.post("/api/parse-symptoms", json={"text": text, "use_ai": use_ai})
        assert res.status_code == 200, res.text
        return res.json()

    run.sent = sent
    yield run
    app.dependency_overrides.clear()


def test_model_is_not_called_without_agreement(ask):
    out = ask(message(reading()), use_ai=False)
    assert ask.sent == []
    assert out["engine"] == "phrase-search"
    assert out["ai_unavailable"] is False


def test_server_switch_is_off_by_default(monkeypatch):
    monkeypatch.delenv("BIOSCOPE_AI", raising=False)
    get_ai_reader.cache_clear()
    assert get_ai_reader() is None
    with TestClient(app) as client:
        out = client.post("/api/parse-symptoms", json={"text": TEXT, "use_ai": True}).json()
    assert out["engine"] == "phrase-search"
    assert out["ai_unavailable"] is True


def test_reads_tags(ask):
    out = ask(
        message(
            reading(
                findings=[
                    finding("tightness"), finding("radiating"), finding("sweating"),
                    finding("fever", "absent"),
                ],
                onset="sudden", duration="hours",
            )
        )
    )
    assert out["engine"] == "ai"
    assert out["region_id"] == "chest_wall"
    assert out["sensations"] == ["tightness", "radiating"]
    assert out["associated"] == ["sweating"]
    assert (out["onset"], out["duration"]) == ("sudden", "hours")
    assert out["negated"] == ["fever"]


def test_request_holds_only_the_text_and_fixed_instructions(ask):
    ask(message(reading()))
    (body,) = ask.sent
    assert body["messages"] == [{"role": "user", "content": TEXT}]
    assert TEXT not in body["system"]
    assert set(body) == {"model", "max_tokens", "system", "messages", "output_config"}


def test_model_is_never_offered_urgency():
    text = json.dumps(build_schema(load_graph())).lower()
    for word in ("triage", "level", "emergency", "urgent", "diagnos"):
        assert word not in text


async def slow():
    await asyncio.sleep(1)
    return message(reading())


@pytest.mark.parametrize(
    "reply",
    [
        httpx2.ConnectError("offline"),
        slow,
        httpx2.Response(401, json={"type": "error", "error": {"type": "authentication_error", "message": "x"}}),
        httpx2.Response(429, json={"type": "error", "error": {"type": "rate_limit_error", "message": "x"}}),
        httpx2.Response(500, json={}),
        message("", "refusal"),
        message(reading(), "refusal"),
        message(reading(), "max_tokens"),
        message(reading(), "schema_enforcement_failed"),
        message(""),
        message("not json"),
        message(json.dumps(reading())[:-20]),
        message({"region_id": "chest_wall"}),
        message(reading(region_id="spleen")),
        message(reading(findings=[finding("made_up")])),
        message(reading(findings=[finding("fever", "maybe")])),
        message(reading(triage="routine")),
    ],
)
def test_every_failure_falls_back_to_keywords(ask, monkeypatch, caplog, reply):
    monkeypatch.setattr(ai_reader, "TIMEOUT_SECONDS", 0.05)
    with caplog.at_level(logging.DEBUG, logger="bioscope.ai"):
        out = ask(reply)
    assert len(ask.sent) == 1  # It was tried once and not retried.
    assert out["ai_unavailable"] is True
    assert out["engine"] == "phrase-search"
    assert out["region_id"] == "chest_wall"
    assert out["sensations"] == ["tightness"]
    assert "AI reader unavailable" in caplog.text
    assert "chest" not in caplog.text and "spleen" not in caplog.text


def test_missing_credentials_fall_back(monkeypatch, tmp_path):
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
    monkeypatch.setenv("BIOSCOPE_AI", "1")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9")  # Never the real service.
    get_ai_reader.cache_clear()
    with TestClient(app) as client:
        out = client.post("/api/parse-symptoms", json={"text": TEXT, "use_ai": True}).json()
    get_ai_reader.cache_clear()
    assert out["ai_unavailable"] is True


def test_daily_limit_stops_calls(ask):
    out = ask(message(reading()), limit=2, times=3)
    assert len(ask.sent) == 2
    assert out["ai_unavailable"] is True


def test_unsure_tags_and_region_are_only_suggested(ask):
    out = ask(
        message(reading(region_id="lungs", region_sure=False, findings=[finding("cough", "unsure")])),
        text="something feels off inside",
    )
    assert out["region_id"] is None and out["associated"] == []
    assert out["suggested"]["region_id"] == "lungs"
    assert out["suggested"]["associated"] == ["cough"]


def test_keyword_finds_are_suggested_not_dropped(ask):
    out = ask(
        message(reading(region_id="stomach", findings=[finding("dull"), finding("sweating", "absent")])),
        text="my dad had a heart attack with sweating, all at once have a sore stomach for days",
    )
    assert out["region_id"] == "stomach"
    assert out["sensations"] == ["dull"] and out["associated"] == []
    assert out["suggested"]["region_id"] == "heart"
    assert out["suggested"]["associated"] == ["sweating"]
    assert out["suggested"]["onset"] == "sudden"
    assert out["suggested"]["duration"] == "days"
    assert out["negated"] == []


def test_conflicting_answers_keep_the_symptom(ask):
    out = ask(message(reading(findings=[finding("nausea"), finding("nausea", "absent")])))
    assert out["associated"] == ["nausea"] and out["negated"] == []


def test_uncovered_text_is_reported_with_real_quotes_only(ask):
    out = ask(message(reading(not_covered=["My ears  are ringing", "you have a tumour"])))
    assert out["incomplete"] is True
    assert out["not_covered"] == ["My ears  are ringing"]
    out = ask(message(reading(not_covered=["invented"])))
    assert out["incomplete"] is True and out["not_covered"] == []
