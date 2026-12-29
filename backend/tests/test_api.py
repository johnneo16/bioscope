from __future__ import annotations

from itertools import combinations

import pytest
from fastapi.testclient import TestClient

from app.engine import LEVEL_RANK, analyze, load_graph, rule_matches
from app.main import app
from app.models import AnalyzeRequest

CHEST = ["chest_skin", "chest_wall", "heart", "lungs"]


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def post(client, **body):
    res = client.post("/api/analyze", json=body)
    assert res.status_code == 200, res.text
    return res.json()


def test_regions_cover_every_depth_layer(client):
    data = client.get("/api/regions").json()
    assert {r["depth_layer"] for r in data["regions"]} == {"skin", "msk", "visceral", "neural"}
    for region in data["regions"]:
        assert region["innervated_by"] and region["referred_zones"] and region["red_flags"]


@pytest.mark.parametrize("region", CHEST)
def test_chest_tightness_radiating_is_an_emergency(client, region):
    data = post(client, region_id=region, sensations=["tightness", "radiating"])
    assert data["triage"]["level"] == "emergency"
    assert "chest_tight_radiating" in [f["id"] for f in data["red_flags"]]


def test_no_input_uses_the_region_baseline(client):
    data = post(client, region_id="stomach")
    assert data["triage"]["level"] == "routine"
    assert data["has_input"] is False
    assert {d["fit"] for g in data["differentials"] for d in g["items"]} == {"unscored"}


def test_reasoning_names_matches_and_gaps(client):
    data = post(client, region_id="heart", sensations=["tightness"])
    attack = next(
        d for g in data["differentials"] for d in g["items"] if d["name"] == "Heart attack"
    )
    assert attack["reasoning"].startswith("You said: a tight or heavy feeling.")
    assert "Also typical: pain that spreads, sweating" in attack["reasoning"]
    assert "Only a doctor can rule it out" in attack["reasoning"]


@pytest.mark.parametrize(
    ("body", "level"),
    [
        ({"region_id": "chest_wall", "sensations": ["sharp"]}, "soon"),
        ({"region_id": "heart", "sensations": ["tightness"]}, "urgent"),
        ({"region_id": "heart", "sensations": ["tightness"], "onset": "sudden"}, "emergency"),
        ({"region_id": "left_shoulder", "sensations": ["dull"]}, "routine"),
        ({"region_id": "left_shoulder", "sensations": ["dull"], "associated": ["sweating"]}, "emergency"),
        ({"region_id": "cervical_spine", "associated": ["clumsy_gait"]}, "urgent"),
        ({"region_id": "cervical_spine", "associated": ["fever", "severe_headache"]}, "emergency"),
        ({"region_id": "liver", "associated": ["jaundice"]}, "urgent"),
        ({"region_id": "liver", "associated": ["jaundice", "fever"]}, "emergency"),
        ({"region_id": "kidneys", "associated": ["fever"]}, "urgent"),
        ({"region_id": "stomach", "associated": ["blood"]}, "emergency"),
    ],
)
def test_triage_levels(client, body, level):
    assert post(client, **body)["triage"]["level"] == level


def test_every_rule_can_fire_in_every_region_it_names():
    graph = load_graph()
    ids = [r.id for r in graph.regions]
    for rule in graph.red_flags:
        w = rule.when
        for region in ids if w.regions == "any" else w.regions:
            offered = next(r.associated for r in graph.regions if r.id == region)
            req = AnalyzeRequest(
                region_id=region,
                sensations=[*w.all_sensations, *w.any_sensations[:1]],
                associated=[*w.all_associated, *[a for a in w.any_associated if a in offered][:1]],
                onset=w.onset[0] if w.onset else None,
                duration=w.duration[0] if w.duration else None,
                side=w.sides[0] if w.sides else None,
            )
            assert rule_matches(rule, req), (rule.id, region)
            result = analyze(graph, req)
            assert LEVEL_RANK[result.triage.level] >= LEVEL_RANK[rule.level]


def test_adding_a_symptom_never_lowers_the_level():
    graph = load_graph()
    sensations = ["sharp", "dull", "radiating", "numbness", "tightness"]
    for region in graph.regions:
        tags = [("s", s) for s in sensations] + [("a", a) for a in region.associated]
        levels = {}
        for size in (1, 2):
            for combo in combinations(tags, size):
                req = AnalyzeRequest(
                    region_id=region.id,
                    sensations=[v for k, v in combo if k == "s"],
                    associated=[v for k, v in combo if k == "a"],
                )
                result = analyze(graph, req)
                assert len(result.questions) == 3
                levels[combo] = LEVEL_RANK[result.triage.level]
        for (a, b) in combinations(tags, 2):
            assert levels[(a, b)] >= max(levels[(a,)], levels[(b,)])


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"region_id": "spleen"}, 404),
        ({"region_id": "heart", "sensations": ["itchy"]}, 422),
        ({"region_id": "heart", "associated": ["made_up"]}, 422),
        ({"region_id": "heart", "typo": 1}, 422),
    ],
)
def test_bad_input_is_rejected(client, body, status):
    assert client.post("/api/analyze", json=body).status_code == status


def parse(client, text):
    res = client.post("/api/parse-symptoms", json={"text": text})
    assert res.status_code == 200
    return res.json()


def test_parse_normalizes_free_text(client):
    out = parse(client, "Sudden squeezing in my chest that spreads down my left arm, and I'm sweating")
    # The arm is where it spreads to; the chest is where it starts.
    assert out["region_id"] == "chest_wall"
    assert set(out["sensations"]) == {"tightness", "radiating"}
    assert out["associated"] == ["sweating"]
    assert out["onset"] == "sudden"


def test_parse_respects_negation(client):
    out = parse(client, "Dull ache in my stomach for 3 weeks, no fever or vomiting, doesn't go away and spreads to my back")
    assert out["region_id"] == "stomach"
    assert set(out["sensations"]) == {"dull", "radiating"}
    assert out["duration"] == "weeks"
    assert out["associated"] == []
    assert set(out["negated"]) == {"fever", "nausea"}


def test_parse_ignores_blood_pressure(client):
    out = parse(client, "I have high blood pressure and a sharp pain in my neck")
    assert out["region_id"] == "cervical_spine"
    assert out["sensations"] == ["sharp"]
    assert out["associated"] == []


def test_parse_rejects_empty_text(client):
    assert client.post("/api/parse-symptoms", json={"text": ""}).status_code == 422
