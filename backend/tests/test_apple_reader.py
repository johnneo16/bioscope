"""The on-device reader, with a stand-in program: no test needs a Mac or Apple's model."""

import asyncio
import sys

import pytest
from fastapi.testclient import TestClient

from app.apple_reader import AppleReader, AppleReadError, Finding, Reading, get_apple_reader, merge
from app.main import app
from app.parser import KeywordParser

STAND_IN = """#!{python}
import json, sys, time
sys.stdin.readline()
print(json.dumps({ready}), flush=True)
for line in sys.stdin:
    text = json.loads(line)["text"]
    if "late" in text:
        time.sleep(1)
    if "crash" in text:
        sys.exit(1)
    if "refuse" in text:
        print(json.dumps({{"error": "guardrailViolation"}}), flush=True)
        continue
    found = [{{"words": text, "tag": "sharp"}}]
    print(json.dumps({{"reading": {{"findings": found, "region": "knee"}}}}), flush=True)
"""


def reader(tmp_path, ready='{"ready": True}', timeout=5.0):
    program = tmp_path / "reader"
    program.write_text(STAND_IN.format(python=sys.executable, ready=ready))
    program.chmod(0o755)
    return AppleReader(program, timeout)


def found(text, *pairs, region="unclear"):
    findings = [Finding(words=w, tag=t) for w, t in pairs]
    return merge(text, Reading(findings=findings, region=region), KeywordParser().parse(text))


def test_adds_a_quoted_tag_and_the_place():
    got = found("it kills when I squat", ("it kills", "severe"), region="knee")
    assert got.region_id == "knee"
    assert "severe" in got.associated
    assert got.quotes["severe"] == "it kills"


def test_a_tag_without_a_real_quote_is_dropped():
    got = found("my knee hurts", ("high temperature", "fever"), ("hurts", "invented_tag"))
    assert "fever" not in got.associated and not got.quotes


@pytest.mark.parametrize("words", ["no fever", "never had a temperature", "I don\u2019t feel hot"])
def test_a_denied_symptom_is_only_asked_about(words):
    got = found(f"my knee hurts, {words}", (words, "fever"))
    assert "fever" not in got.associated
    assert "fever" in got.suggested.associated


def test_what_keywords_read_is_never_removed():
    text = "sharp pain in my left knee since yesterday"
    base = KeywordParser().parse(text)
    got = found(text, region="heart")
    assert (got.region_id, got.side, got.sensations) == (base.region_id, base.side, base.sensations)


async def started(tmp_path, **options):
    r = reader(tmp_path, **options)
    r.warm_up()
    await r._starting
    return r


def test_nobody_waits_while_it_starts(tmp_path):
    async def go():
        r = reader(tmp_path)
        with pytest.raises(AppleReadError):
            await r.read("ok")
        await r._starting
        answer = await r.read("ok")
        await r.close()
        return answer

    assert asyncio.run(go()).findings[0].words == "ok"


def test_a_late_answer_never_belongs_to_the_next_text(tmp_path):
    async def go():
        r = await started(tmp_path, timeout=0.2)
        process = r._process
        with pytest.raises(TimeoutError):
            await r.read("late")
        with pytest.raises(AppleReadError):  # At once, not after another wait.
            await r.read("meanwhile")
        await r._late
        r._rest_until = 0.0
        r.timeout = 5.0
        answer = await r.read("next")
        same = r._process is process
        await r.close()
        return answer, same

    answer, same = asyncio.run(go())
    assert answer.findings[0].words == "next"
    assert same, "a restart costs far more than waiting"


@pytest.mark.parametrize("text", ["my knee, crash", "my knee, refuse"])
def test_every_failure_gives_the_keyword_result(tmp_path, caplog, text):
    apple = reader(tmp_path)
    app.dependency_overrides[get_apple_reader] = lambda: apple
    try:
        with TestClient(app) as client:

            async def start():
                apple.warm_up()
                await apple._starting

            client.portal.call(start)
            got = client.post("/api/parse-symptoms", json={"text": text}).json()
            assert got["ai_unavailable"] is True and got["region_id"] == "knee"
            client.portal.call(apple.close)
    finally:
        app.dependency_overrides.clear()
    assert text not in caplog.text


def test_page_does_not_promise_a_model_that_is_switched_off(tmp_path):
    apple = reader(tmp_path, ready='{"ready": False, "reason": "off"}')

    async def go():
        apple.warm_up()
        await apple._starting

    asyncio.run(go())
    app.dependency_overrides[get_apple_reader] = lambda: apple
    try:
        assert TestClient(app).get("/api/regions").json()["device_reading"] is False
    finally:
        app.dependency_overrides.clear()


def test_closing_leaves_no_program_behind(tmp_path):
    async def go():
        r = await started(tmp_path, timeout=0.1)
        with pytest.raises(TimeoutError):
            await r.read("late")
        process = r._process
        await r.close()
        await asyncio.wait_for(process.wait(), 5)
        return r._process

    assert asyncio.run(go()) is None


def test_quick_never_asks_the_model():
    class Never:
        available = True

        async def read(self, text):
            raise AssertionError("asked")

    app.dependency_overrides[get_apple_reader] = lambda: Never()
    try:
        got = TestClient(app).post("/api/parse-symptoms", json={"text": "my knee hurts", "quick": True}).json()
    finally:
        app.dependency_overrides.clear()
    assert got["region_id"] == "knee" and got["ai_unavailable"] is True
