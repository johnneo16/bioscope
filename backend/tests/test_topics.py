from __future__ import annotations

import json
import re
from datetime import date
from itertools import combinations

import pytest
from test_profiles import auth, client, make, save  # noqa: F401

from app.engine import load_graph
from app.profile_models import Answers, load_catalog
from app.topics import AGES, TOPICS_PATH, held, load_topics, related, topics_for, unclear

THIS_YEAR = date.today().year
RULES = load_topics()[0].topics
PROFILE = [t for t in RULES if t.symptoms is None]
SYMPTOM = [t for t in RULES if t.symptoms]


def answers_for(keys):
    given: dict = {"conditions": [], "family": []}
    for key in keys:
        field, _, value = key.partition(":")
        if key in AGES:
            given["birth_year"] = THIS_YEAR - AGES[key][0] - 1
        elif field == "medicines":
            given["medicines"] = [{"name": "Amlodipine"}]
        elif field in ("conditions", "family"):
            given[field].append(value)
        else:
            given[field] = value
    return Answers(**given)


def ids(topics):
    return {t.id for t in topics}


@pytest.mark.parametrize("rule", RULES, ids=lambda r: r.id)
def test_every_topic_is_found_by_each_of_its_rules(rule):
    for option in rule.when:
        answers = answers_for(option)
        if rule.symptoms is None:
            assert rule.id in ids(topics_for(answers))
            continue
        for region in rule.symptoms.regions or ["lungs", "foot"]:
            for sign in rule.symptoms.any or [None]:
                assert rule.id in ids(related(answers, region, [sign] if sign else []))


def test_search_never_hides_what_the_rules_allow():
    """The vector search only proposes. Compare it with trying every rule."""
    keys = sorted({k for r in RULES for o in r.when for k in o})
    signs = sorted({s for r in SYMPTOM for s in r.symptoms.any or []})
    for pair in combinations(keys, 2):
        if len({k.partition(":")[0] for k in pair} - {"conditions", "family"}) == 1 and pair[0][:4] == pair[1][:4]:
            continue  # two answers to one question
        answers = answers_for(pair)
        have = held(answers)

        def allowed(rule):
            return any(have.issuperset(o) for o in rule.when) and not have & set(rule.unless)

        assert ids(topics_for(answers)) == {r.id for r in PROFILE if allowed(r)}
        for region in ("lungs", "calf", "foot", "stomach"):
            fits = {
                r.id
                for r in SYMPTOM
                if allowed(r) and (r.symptoms.regions is None or region in r.symptoms.regions)
            }
            assert ids(related(answers, region, signs)) == fits


def test_open_questions_and_no_answers_give_no_topics():
    assert topics_for(Answers()) == [] == related(Answers(), "lungs", ["breathless", "cough"])
    calm = Answers(
        no_conditions=True, no_family=True, no_medicines=True, no_allergies=True, blood_thinner="unsure",
        pregnant="no", smoking="no", alcohol="none", active_days="5-7", sleep="6_to_8", birth_year=THIS_YEAR - 30,
    )
    assert topics_for(calm) == []


def test_age_topics_wait_until_the_age_is_certain():
    for age, shown in ((39, False), (40, False), (41, True), (74, True), (75, False)):
        assert ("heart_check" in ids(topics_for(Answers(birth_year=THIS_YEAR - age)))) is shown, age


def test_a_known_condition_replaces_the_check_for_it():
    assert "bp_test" in ids(topics_for(Answers(family=["high_blood_pressure"])))
    both = topics_for(Answers(family=["high_blood_pressure"], conditions=["high_blood_pressure"]))
    assert "bp_test" not in ids(both) and "bp_follow_up" in ids(both)


def test_each_topic_names_all_answers_behind_it():
    topics = topics_for(Answers(family=["early_heart_disease"], conditions=["diabetes"], smoking="yes"))
    (risk,) = [t for t in topics if t.id == "heart_risk"]
    assert risk.because == "Because heart disease before 60 runs in your family, you have diabetes and you smoke"


def test_topics_are_worded_as_questions_and_have_a_source_that_was_read():
    banned = re.compile(r"\b(probab\w*|likely|chance of having|diagnos\w*|you have|%)", re.I)
    for t in RULES:
        assert t.ask.endswith("?") and t.source.says
        assert t.source.url.startswith("https://www.nhs.uk/") and t.source.read <= date.today()
        assert not banned.search(f"{t.title} {t.ask}"), t.id
    assert "Not yet reviewed by a clinician" in json.loads(TOPICS_PATH.read_text("utf-8"))["about"]


@pytest.mark.parametrize(
    ("typed", "found"),
    [
        ("Hypertension", "high_blood_pressure"), ("hypertenson", "high_blood_pressure"), ("sugar", "diabetes"),
        ("Atrial fibrilation", "irregular_heartbeat"), ("DVT", "blood_clot"), ("heart attack", "heart_disease"),
        ("Hypotension", None), ("low blood pressure", None), ("Low BP", None), ("kidney stones", None),
        ("low blood sugar", None), ("Migraine", None), ("no diabetes", None), ("prediabetes", None),
    ],
)  # fmt: skip
def test_typed_conditions_are_only_ever_a_question(typed, found):
    answers = Answers(other_conditions=[typed])
    assert [u.id for u in unclear(answers)] == ([found] if found else [])
    assert topics_for(answers) == []


def test_wordings_point_to_one_condition_only():
    catalog = load_catalog()
    words = [w for c in catalog.conditions for w in (c.label.lower(), *c.also)] + catalog.different
    assert len(words) == len(set(words))


def test_the_profile_carries_its_topics_and_related_ones_need_the_login(client):  # noqa: F811
    opened = make(client)
    assert opened["profile"]["topics"] == []
    profile = save(client, opened, conditions=["asthma"], other_conditions=["hypertension"]).json()
    assert "asthma_plan" in {t["id"] for t in profile["topics"]}
    assert profile["unclear"] == [
        {"text": "hypertension", "id": "high_blood_pressure", "label": "High blood pressure"}
    ]
    body = {"region_id": "lungs", "sensations": [], "associated": ["cough"]}
    url = "/api/profiles/me/related"
    assert client.post(url, json=body).status_code == 401
    (topic,) = client.post(url, json=body, headers=auth(opened)).json()["topics"]
    assert topic["id"] == "s_asthma" and set(topic["source"]) == {"title", "url"}


def test_a_checked_symptom_is_not_saved_or_logged(client, tmp_path, caplog):  # noqa: F811
    caplog.set_level("DEBUG")
    opened = make(client)
    save(client, opened, conditions=["asthma"])
    before = [p.read_bytes() for p in (tmp_path / "profiles").iterdir()]
    body = {"region_id": "lungs", "associated": ["cough"]}
    client.post("/api/profiles/me/related", json=body, headers=auth(opened))
    assert [p.read_bytes() for p in (tmp_path / "profiles").iterdir()] == before
    assert "cough" not in caplog.text and "asthma" not in caplog.text


def test_topics_only_use_known_places():
    places = {r.id for r in load_graph().regions}
    assert all(set(r.symptoms.regions or []) <= places for r in SYMPTOM)
