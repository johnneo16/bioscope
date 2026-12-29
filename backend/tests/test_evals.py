from app.engine import load_graph
from app.models import DURATION_LABELS, ONSET_LABELS, SENSATION_LABELS, ParseResponse
from evals.run import load_sentences, score


def answer(want, **changes):
    tags = want["tags"]
    base = dict(
        engine="test", region_id=next(iter(want["region"]), None),
        sensations=[t for t in tags if t in SENSATION_LABELS],
        associated=[t for t in tags if t not in SENSATION_LABELS],
        onset=want["onset"], duration=want["duration"], side=want["side"], negated=want["absent"],
        incomplete=want["uncovered"],
    )
    return ParseResponse(**{**base, **changes})


def test_sentences_use_known_tags():
    graph = load_graph()
    tags = {*SENSATION_LABELS, *graph.associated_symptoms}
    sentences = load_sentences()
    # Every sign that counts anywhere has a sentence of its own (REQ-10).
    assert set(graph.anywhere) <= {t for s in sentences for t in s["tags"]}
    assert len({s["text"] for s in sentences}) == 86
    for s in sentences:
        assert {*s["tags"], *s["absent"], *s["ok"]} <= tags, s["text"]
        assert not set(s["tags"]) & {*s["absent"], *s["ok"]}, s["text"]
        assert set(s["region"]) <= {r.id for r in graph.regions}, s["text"]
        assert s["onset"] in {None, *ONSET_LABELS} and s["duration"] in {None, *DURATION_LABELS}


def test_a_perfect_reader_scores_perfectly():
    for want in load_sentences():
        s = score(want, answer(want))
        assert s["right"] == s["total"] and s["region_ok"], want["text"]
        assert not (s["missed"] or s["too_urgent"] or s["needs_confirming"] or s["uncovered_missed"])


def test_a_missed_red_flag_is_counted_unless_it_is_suggested():
    want = next(s for s in load_sentences() if "coffee grounds" in s["text"])
    assert score(want, answer(want, associated=["nausea"]))["missed"] == ["any_blood_cough_vomit"]
    hinted = score(want, answer(want, associated=["nausea"], suggested={"associated": ["blood_cough_vomit"]}))
    assert hinted["missed"] == [] and hinted["needs_confirming"]
