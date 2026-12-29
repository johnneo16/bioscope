import json
import random

import pytest
from fastapi.testclient import TestClient

from app import ai_reader, phrase_search
from app.main import app
from app.parser import KeywordParser
from app.vector_store import VectorStore
from evals.run import HOLDOUT, load_sentences, score

client = TestClient(app)


def read(text):
    return phrase_search.add_suggestions(text, KeywordParser().parse(text))


def test_every_pair_of_choices_is_stored():
    made = phrase_search.expand("a|b|c d|e f|g|h", random.Random(1))
    for x, y in [(x, y) for x in "abc" for y in "de"] + [(x, y) for x in "de" for y in "fgh"]:
        assert any(x in m and y in m for m in made)
    assert len(made) < 3 * 2 * 3


def test_every_symptom_has_wordings():
    phrase_search.check_tags()
    listed = json.loads(phrase_search.PHRASES.read_text())
    assert set(listed["associated"]) == set(phrase_search.load_graph().associated_symptoms)


def test_unknown_tags_stop_the_build(tmp_path, monkeypatch):
    bad = tmp_path / "p.json"
    bad.write_text('{"about": "", "associated": {"made_up": ["x"]}}')
    monkeypatch.setattr(phrase_search, "PHRASES", bad)
    with pytest.raises(ValueError, match="made_up"):
        phrase_search.check_tags()


def test_database_survives_saving_and_finds_the_same(tmp_path):
    store = phrase_search.build()
    store.save(tmp_path / "db.jsonl")
    again = VectorStore.load(tmp_path / "db.jsonl")
    assert again.stamp == store.stamp and len(again.documents) == len(store.documents)
    assert again.search("sans phool raha")[0][1] == store.search("sans phool raha")[0][1]


@pytest.mark.parametrize("content", [None, "", "{broken", '{"stamp": "old", "rarity": {}}\n'])
def test_missing_damaged_or_old_database_is_made_again(tmp_path, monkeypatch, content):
    path = tmp_path / "db.jsonl"
    if content is not None:
        path.write_text(content)
    monkeypatch.setattr(phrase_search, "DATABASE", path)
    phrase_search.get_store.cache_clear()
    try:
        assert len(phrase_search.get_store().documents) > 1000
    finally:
        phrase_search.get_store.cache_clear()


def test_search_never_changes_what_keywords_read():
    for want in load_sentences() + load_sentences(HOLDOUT):
        before, after = KeywordParser().parse(want["text"]), read(want["text"])
        for field in ("region_id", "side", "area", "sensations", "associated", "onset", "duration", "negated"):
            assert getattr(before, field) == getattr(after, field), want["text"]
        assert not {*after.suggested.sensations, *after.suggested.associated} & {
            *before.sensations, *before.associated, *before.negated
        }


@pytest.mark.parametrize(
    "text, tag",
    [("mujhe seene mein dard hai aur saans nahi aa rahi", "struggling_breathe"),
     ("khoon ki ulti", "blood_cough_vomit"), ("feaver", "fever"), ("ghutne mein sujan hai", "swollen_leg")],
)
def test_hinglish_and_misspellings_are_suggested(text, tag):
    out = read(text)
    assert tag in out.suggested.associated and tag not in out.associated


@pytest.mark.parametrize("text", ["bukhar nahi hai", "no feaver", "my neck", "how does the liver work"])
def test_no_suggestion_without_reason(text):
    assert read(text).suggested.associated == []


@pytest.mark.parametrize("sentences, missed, wrong", [(load_sentences(), 5, 15), (load_sentences(HOLDOUT), 3, 8)])
def test_quality_does_not_get_worse(sentences, missed, wrong):
    results = [score(w, read(w["text"])) for w in sentences]
    assert sum(bool(r["missed"]) for r in results) <= missed
    assert sum(len(r["extra"]) for r in results) <= wrong


def test_api_uses_search_and_survives_its_failure(monkeypatch, caplog):
    ask = lambda: client.post("/api/parse-symptoms", json={"text": "ghutne mein sujan hai"}).json()
    assert ask()["suggested"]["region_id"] == "knee"

    def broken(*_):
        raise RuntimeError("ghutne mein sujan hai")

    monkeypatch.setattr(ai_reader, "add_suggestions", broken)
    assert ask()["engine"] == "keyword-stub"
    assert "ghutne" not in caplog.text
    monkeypatch.setenv("BIOSCOPE_SEARCH", "0")
    assert ask()["engine"] == "keyword-stub"


def test_longest_text_is_still_quick():
    import time

    start = time.perf_counter()
    read(("my chest hurts and i cant breth properly " * 60)[:2000])
    assert time.perf_counter() - start < 5
