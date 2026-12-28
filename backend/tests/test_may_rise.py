"""An unanswered question must be noticed whenever its answer could raise the urgency."""

from itertools import combinations

import pytest
from fastapi.testclient import TestClient

from app.ai_reader import get_ai_reader
from app.engine import LEVEL_RANK, analyze, load_graph
from app.main import app
from app.models import AnalyzeRequest, Suggestion

client = TestClient(app)


def ask(region, unconfirmed, **entry):
    res = client.post(
        "/api/analyze", json={"region_id": region, **entry, "unconfirmed": unconfirmed}
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_a_possible_red_flag_is_noticed_but_not_applied():
    got = ask("stomach", {"associated": ["blood"]}, associated=["nausea"])
    assert got["may_rise"] and got["triage"]["level"] == "routine" and not got["red_flags"]


def test_an_answer_that_changes_nothing_is_not_flagged():
    assert not ask("stomach", {"associated": ["after_eating"]}, sensations=["dull"])["may_rise"]
    assert not client.post("/api/analyze", json={"region_id": "stomach"}).json()["may_rise"]


def test_emergency_cannot_rise():
    got = ask("stomach", {"associated": ["severe"]}, associated=["blood"])
    assert got["triage"]["level"] == "emergency" and not got["may_rise"]


def test_another_region_counts():
    assert ask("liver", {"region_id": "stomach"}, associated=["blood"])["may_rise"]


@pytest.mark.parametrize("region", [r.id for r in load_graph().regions])
def test_agrees_with_confirming_every_pair(region):
    graph = load_graph()
    for pair in combinations(graph.associated_symptoms, 2):
        for onset in ("sudden", None):
            maybe = Suggestion(associated=list(pair), onset=onset)
            now = analyze(graph, AnalyzeRequest(region_id=region, unconfirmed=maybe))
            after = analyze(
                graph, AnalyzeRequest(region_id=region, associated=list(pair), onset=onset)
            )
            if LEVEL_RANK[after.triage.level] > LEVEL_RANK[now.triage.level]:
                assert now.may_rise, pair


@pytest.mark.parametrize(
    "maybe, status", [({"associated": ["nope"]}, 422), ({"region_id": "nope"}, 404)]
)
def test_unknown_values_are_rejected(maybe, status):
    body = {"region_id": "stomach", "unconfirmed": maybe}
    assert client.post("/api/analyze", json=body).status_code == status


def test_regions_say_whether_ai_reading_is_on():
    assert client.get("/api/regions").json()["ai_reading"] is False
    app.dependency_overrides[get_ai_reader] = lambda: object()
    try:
        assert client.get("/api/regions").json()["ai_reading"] is True
    finally:
        app.dependency_overrides.clear()
