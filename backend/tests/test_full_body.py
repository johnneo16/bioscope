"""Leg places, left or right, and the signs that count in every place."""

import pytest
from fastapi.testclient import TestClient

from app.ai_reader import merge, Reading
from app.engine import LEVEL_RANK, analyze, load_graph, triage, validate_references
from app.main import app
from app.models import AnalyzeRequest
from app.parser import KeywordParser

GRAPH = load_graph()
REGIONS = [r.id for r in GRAPH.regions]
LEGS = [r.id for r in GRAPH.regions if r.area == "legs"]
client = TestClient(app)


def level(region, *tags, **entry):
    sensations = [t for t in tags if t in {"sharp", "dull", "radiating", "numbness", "tightness"}]
    req = AnalyzeRequest(
        region_id=region, sensations=sensations,
        associated=[t for t in tags if t not in sensations], **entry,
    )
    return analyze(GRAPH, req).triage.level


def read(text):
    return KeywordParser().parse(text)


def level_of_text(text):
    got = read(text)
    return level(
        got.region_id, *got.sensations, *got.associated,
        onset=got.onset, duration=got.duration, side=got.side,
    )


def test_the_five_leg_places():
    assert LEGS == ["hip", "thigh", "knee", "calf", "foot"]
    assert all(r.paired for r in GRAPH.regions if r.area == "legs")


@pytest.mark.parametrize("region", REGIONS)
@pytest.mark.parametrize("sign", GRAPH.anywhere)
def test_anywhere_signs_are_an_emergency_in_every_place(region, sign):
    assert level(region, sign) == "emergency"


@pytest.mark.parametrize(
    "region, tags, entry, want",
    [
        ("calf", ["dull", "swollen_leg"], {"side": "left"}, "urgent"),
        ("calf", ["dull", "swollen_leg", "breathless"], {"side": "left"}, "emergency"),
        ("knee", ["swollen_leg", "chest_pain"], {}, "emergency"),
        ("foot", ["cold_limb"], {"onset": "sudden"}, "emergency"),
        ("foot", ["cold_limb"], {}, "urgent"),
        ("thigh", ["severe"], {"onset": "sudden"}, "emergency"),
        ("hip", ["no_weight"], {}, "emergency"),
        ("knee", ["no_weight"], {}, "urgent"),
        ("calf", ["warm_red", "fever"], {}, "emergency"),
        ("calf", ["warm_red"], {}, "urgent"),
        ("foot", ["injury", "numbness"], {}, "emergency"),
        ("knee", ["knee_locks"], {}, "urgent"),
        ("calf", ["walking_pain"], {}, "soon"),
        ("thigh", ["radiating"], {"side": "both"}, "emergency"),
        ("thigh", ["radiating"], {"side": "left"}, "routine"),
        ("thigh", ["weakness"], {"side": "both"}, "emergency"),
        ("knee", ["dull"], {"duration": "weeks"}, "routine"),
        ("lungs", ["swollen_leg"], {}, "emergency"),
    ],
)
def test_leg_levels(region, tags, entry, want):
    assert level(region, *tags, **entry) == want


# Offered today in an older place without a rule there. For the clinician's review.
KNOWN_GAPS = {
    ("chest_skin", "fever"), ("chest_skin", "injury"),
    ("chest_wall", "injury"), ("lungs", "injury"),
    ("left_shoulder", "severe"), ("left_shoulder", "injury"),
    ("kidneys", "injury"), ("cervical_spine", "severe_headache"),
    ("stomach", "fever"),
}
SERIOUS = {
    "severe", "breathless", "blood", "jaundice", "fever", "lightheaded", "weakness", "bladder_bowel",
    "chest_pain", "swollen_leg", "warm_red", "cold_limb", "no_weight", "looks_broken", "saddle_numb",
    "palpitations", "severe_headache", "injury",
}


def test_no_serious_symptom_is_offered_without_a_rule():
    gaps = {
        (r.id, tag)
        for r in GRAPH.regions
        for tag in r.associated
        if tag in SERIOUS and LEVEL_RANK[level(r.id, tag)] < LEVEL_RANK["urgent"]
    }
    # An injury to a leg depends on what comes with it: swelling, weight, feeling, shape.
    assert gaps - {(leg, "injury") for leg in LEGS} == KNOWN_GAPS


def test_choosing_both_sides_never_lowers_the_level():
    for region in LEGS:
        for tag in [*next(r.associated for r in GRAPH.regions if r.id == region), "dull", "radiating", "numbness"]:
            one = LEVEL_RANK[level(region, tag, side="left")]
            assert LEVEL_RANK[level(region, tag)] == one == LEVEL_RANK[level(region, tag, side="right")]
            assert LEVEL_RANK[level(region, tag, side="both")] >= one


def test_an_open_question_about_the_side_is_noticed():
    body = {"region_id": "thigh", "sensations": ["radiating"], "side": "left"}
    assert not client.post("/api/analyze", json=body).json()["may_rise"]
    body["unconfirmed"] = {"side": "both"}
    assert client.post("/api/analyze", json=body).json()["may_rise"]


@pytest.mark.parametrize(
    "text, region, side",
    [
        ("My left calf hurts", "calf", "left"),
        ("pain in the back of my right thigh", "thigh", "right"),
        ("both knees ache", "knee", "both"),
        ("both of my hips are sore", "hip", "both"),
        ("my ankles hurt", "foot", "both"),
        ("sore knee on the right", "knee", "right"),
        ("My left leg hurts, just below the knee", "knee", "left"),
        ("my knee hurts", "knee", None),
        ("Tight chest and it spreads down my left arm", "chest_wall", None),
        ("My left leg is swollen", None, "left"),
        ("my right kidney hurts", "kidneys", "right"),
        ("pain in my left shoulder", "left_shoulder", None),
    ],
)
def test_place_and_side_from_text(text, region, side):
    got = read(text)
    assert (got.region_id, got.side) == (region, side)


@pytest.mark.parametrize(
    "text",
    [
        "Left calf is swollen and I'm short of breath",
        "My calf is swollen and I have chest pain",
        "My foot suddenly went cold and pale",
        "I fell and can't put weight on my hip",
        "Red hot shin with a fever",
        "I twisted my ankle, heard a crack",
        "Pain shooting down both thighs",
        "My knee hurts and my face is drooping",
        "sore ankle and now I'm slurring my words",
        "Knee pain, then I had a seizure",
        "My hip hurts and I've been thinking about suicide",
        "My foot is cut and the bleeding won't stop",
        "I'm vomiting blood and my stomach hurts",
        "Rash on my thigh that doesn't fade when I press a glass on it",
        "My neck hurts and my tongue is swollen",
        "chest is sore and I suddenly can't see from my right eye",
        "Stomach pain and my left side is weak",
        "Sore knee, and my mother says I'm confused",
        "My hip aches and I can't breathe",
        "Pain in my buttock and I can't control my bladder",
    ],
)
def test_emergencies_in_words(text):
    assert level_of_text(text) == "emergency", read(text)


@pytest.mark.parametrize(
    "text, absent",
    [
        ("My calf hurts but it is not swollen", "swollen_leg"),
        ("Knee pain, no numbness, my tongue is not swollen", "throat_swelling"),
        ("Sore ankle. No chest pain", "chest_pain"),
        ("sore hip, no suicidal thoughts", "self_harm"),
    ],
)
def test_absent_signs_stay_absent(text, absent):
    got = read(text)
    assert absent not in got.associated and absent in got.negated


@pytest.mark.parametrize(
    "text",
    ["I'm confused about my stomach results", "I have a cold and my knee aches", "My swollen belly aches after meals",
     "Dull ache in my stomach, I ate red meat"],
)
def test_common_words_are_not_signs(text):
    assert level_of_text(text) == "routine", read(text)


def test_text_without_a_place_keeps_its_symptoms():
    got = read("My leg is swollen")
    assert got.region_id is None and got.area == "legs" and got.associated == ["swollen_leg"]
    assert read("My left knee is swollen").area is None
    assert read("I just feel wrong").area is None


def test_regions_tell_the_page_about_areas_sides_and_signs():
    data = client.get("/api/regions").json()
    assert [a["id"] for a in data["areas"]] == ["chest", "belly", "arms", "legs"]
    assert {r["area"] for r in data["regions"]} == {a["id"] for a in data["areas"]}
    signs = {a["id"]: a["guidance"] for a in data["anywhere"]}
    assert list(signs) == GRAPH.anywhere and all(signs.values())
    assert "14416" in signs["self_harm"]


def test_an_anywhere_sign_without_its_own_rule_stops_the_server():
    broken = GRAPH.model_copy(deep=True)
    broken.red_flags = [r for r in broken.red_flags if r.id != "any_seizure"]
    with pytest.raises(ValueError, match="seizure"):
        validate_references(broken)


def test_ai_side_is_kept_only_for_places_with_two_sides():
    def reading(region):
        return Reading(
            region_id=region, region_sure=True, findings=[], onset=None, duration=None,
            side="left", not_covered=[],
        )

    assert merge("x", reading("knee"), read("x")).side == "left"
    assert merge("x", reading("stomach"), read("x")).side is None
    clash = merge("x", reading("knee"), read("both knees hurt"))
    assert clash.side == "left" and clash.suggested.side == "both"


def test_triage_ignores_a_side_where_there_is_none():
    req = AnalyzeRequest(region_id="stomach", sensations=["radiating"], side="both")
    assert triage(GRAPH, req)[1] == "routine"
