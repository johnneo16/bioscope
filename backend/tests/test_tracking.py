from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest

from app import profile_store
from app.engine import analyze, load_graph
from app.models import AnalyzeRequest
from app.profile_models import Answers, Contents, Course, Dose, Tracking, load_catalog
from app.tracking import follow_answers

from test_profiles import auth, client, files, make, save, unlock  # noqa: F401

TODAY = date.today()
AGO = lambda days: (TODAY - timedelta(days=days)).isoformat()  # noqa: E731
COUGH = {"region_id": "lungs", "associated": ["cough"], "side": "both"}


@pytest.fixture
def me(client):  # noqa: F811
    opened = make(client)

    def call(method, path, body=None, status=200):
        res = client.request(method, f"/api/profiles/me{path}", json=body, headers=auth(opened))
        assert res.status_code == status, res.text
        return res.json()

    call.opened, call.client = opened, client
    return call


def dose(text="5 mg", start=None, noted=None):
    return {"dose": text, "start": start, "noted": noted or TODAY.isoformat()}


def reading(kind="pressure", value=127, lower=81, at=None):
    return {"kind": kind, "value": value, "lower": lower, "at": at or f"{AGO(1)}T08:10"}


def test_saving_answers_keeps_the_history(me):
    me("POST", "/checks", {"entry": COUGH})
    me("POST", "/readings", reading())
    before = me("POST", "/medicines", {"name": "Amlodipine", "doses": [dose(start=AGO(90))]})
    after = save(me.client, me.opened, revision=before["revision"], **{**before["answers"], "smoking": "no"}).json()
    assert after["tracking"] == before["tracking"] and after["answers"]["smoking"] == "no"
    assert unlock(me.client).json()["profile"]["tracking"] == before["tracking"]


def test_the_history_is_encrypted_and_never_logged(me, tmp_path, caplog):
    caplog.set_level("DEBUG")
    me("POST", "/checks", {"entry": COUGH})
    me("POST", "/readings", reading(value=163.25))
    me("POST", "/medicines", {"name": "Amlodipine", "doses": [dose()]})
    me("POST", "/readings", reading(value=9999.5), 422)
    (path,) = files(tmp_path)
    for secret in ("cough", "163.25", "Amlodipine", "9999.5"):
        assert secret not in path.read_text() and secret not in caplog.text


def test_the_history_needs_the_login(client):  # noqa: F811
    for method, path, body in (
        ("POST", "/checks", {"entry": COUGH}), ("POST", "/readings", reading()), ("DELETE", "/readings/x", None),
        ("POST", "/medicines", {"name": "A", "doses": [dose()]}),
    ):  # fmt: skip
        assert client.request(method, f"/api/profiles/me{path}", json=body).status_code == 401


def test_another_person_cannot_reach_an_entry(me):
    item = me("POST", "/readings", reading())["tracking"]["readings"][0]["id"]
    other = make(me.client, name="Ben")
    res = me.client.delete(f"/api/profiles/me/readings/{item}", headers=auth(other))
    assert res.status_code == 404 and len(me("GET", "")["tracking"]["readings"]) == 1


# --- checks -------------------------------------------------------------------------


def test_a_saved_check_holds_the_result_of_the_rules_and_no_typed_text(me):
    for signs in (["cough"], ["cough", "breathless"], ["blood"]):
        entry = {**COUGH, "associated": signs}
        check = me("POST", "/checks", {"entry": entry})["tracking"]["checks"][-1]
        assert check["level"] == analyze(load_graph(), AnalyzeRequest(**entry)).triage.level
        assert check["associated"] == signs and check["still"] is check["gone"] is None
    assert set(check) == {
        "id", "at", "region_id", "side", "sensations", "associated", "onset", "duration", "level", "still", "gone",
    }  # fmt: skip
    me("POST", "/checks", {"entry": COUGH, "level": "routine"}, 422)


def test_an_unfinished_check_is_not_saved(me):
    assert me("POST", "/checks", {"entry": {"region_id": "lungs", "side": "both"}}, 422)["detail"] == "unfinished"
    assert me("POST", "/checks", {"entry": {**COUGH, "region_id": "tail"}}, 422)["detail"] == "invalid"
    # A question about the typed text is open, and its answer would make this an emergency.
    open_question = {"region_id": "stomach", "sensations": ["dull"], "unconfirmed": {"associated": ["blood"]}}
    assert me("POST", "/checks", {"entry": open_question}, 422)["detail"] == "unfinished"
    assert me("GET", "")["tracking"]["checks"] == []


def test_a_corrected_check_replaces_only_its_own_first_version(me):
    first = me("POST", "/checks", {"entry": COUGH})["tracking"]["checks"][0]["id"]
    fixed = {**COUGH, "associated": ["cough", "fever"]}
    (check,) = me("POST", "/checks", {"entry": fixed, "replaces": first})["tracking"]["checks"]
    assert check["associated"] == ["cough", "fever"]
    other = {"region_id": "heart", "associated": ["fever"]}
    assert len(me("POST", "/checks", {"entry": other, "replaces": check["id"]})["tracking"]["checks"]) == 2


def test_a_check_is_still_there_or_gone_or_not_said(me):
    item = me("POST", "/checks", {"entry": COUGH})["tracking"]["checks"][0]["id"]
    get = lambda body, status=200: me("PUT", f"/checks/{item}", body, status)  # noqa: E731
    assert get({"still": True})["tracking"]["checks"][0]["still"] == TODAY.isoformat()
    (check,) = get({"gone": TODAY.isoformat()})["tracking"]["checks"]
    assert check["gone"] == TODAY.isoformat() and check["still"] is None
    assert get({"gone": AGO(1)}, 422)["detail"] == "dates"
    get({"gone": AGO(-1)}, 422)
    get({"still": True, "gone": TODAY.isoformat()}, 422)
    assert get({})["tracking"]["checks"][0]["gone"] is None


# --- readings -----------------------------------------------------------------------


def test_readings_are_kept_in_order_of_time_and_can_be_removed(me):
    for days in (3, 9, 1):
        profile = me("POST", "/readings", reading(at=f"{AGO(days)}T08:10"))
    ats = [r["at"][:10] for r in profile["tracking"]["readings"]]
    assert ats == [AGO(9), AGO(3), AGO(1)]
    item = profile["tracking"]["readings"][1]["id"]
    assert len(me("DELETE", f"/readings/{item}")["tracking"]["readings"]) == 2
    assert me("DELETE", f"/readings/{item}", status=404)["detail"] == "gone"


@pytest.mark.parametrize(
    "body",
    [
        reading(value=1270), reading(value=80, lower=120), reading(lower=None), reading("weight", 69.4, 40),
        reading("height", 160, None), reading("weight", 5, None), reading(at=f"{AGO(-1)}T08:10"),
        reading(at="1700-01-01T08:10"), reading(at="2026-01-01T08:10:00Z"),
    ],
)  # fmt: skip
def test_typing_mistakes_are_refused(me, body):
    me("POST", "/readings", body, 422)


def test_a_reading_is_never_judged(me):
    """No level, range or comment comes back, and very high readings are kept as they are."""
    kinds = {m.id for m in load_catalog().measurements}
    assert kinds == {"pressure", "weight", "pulse", "sugar_mmol", "sugar_mg"}
    calm = me("POST", "/readings", reading())
    high = me("POST", "/readings", reading(value=230, lower=140))
    assert set(high["tracking"]["readings"][0]) == {"id", "kind", "value", "lower", "at"}
    assert high["topics"] == calm["topics"] and high["points"] == calm["points"]


# --- medicines ----------------------------------------------------------------------


def test_a_dose_change_updates_the_answers_and_blocks_an_older_window(me):
    old = me("POST", "/medicines", {"name": "Amlodipine", "doses": [dose(start=AGO(90))]})
    item = old["tracking"]["medicines"][0]["id"]
    new = me("PUT", f"/medicines/{item}", {
        "name": "Amlodipine", "doses": [dose(start=AGO(90)), dose("10 mg", AGO(5))],
    })  # fmt: skip
    assert new["answers"]["medicines"] == [{"name": "Amlodipine", "dose": "10 mg"}]
    assert "medicines:Amlodipine, 10 mg" in {p["id"] for p in new["points"]}
    late = save(me.client, me.opened, revision=old["revision"], **old["answers"])
    assert late.status_code == 409


def test_stopping_the_last_medicine_is_not_the_answer_none(me):
    item = me("POST", "/medicines", {"name": "Iron", "doses": [dose("")]})["tracking"]["medicines"][0]["id"]
    body = {"name": "Iron", "doses": [dose("")], "stopped": TODAY.isoformat(), "end": AGO(2)}
    profile = me("PUT", f"/medicines/{item}", body)
    assert profile["answers"]["medicines"] == [] and profile["answers"]["no_medicines"] is False
    assert profile["tracking"]["medicines"][0]["end"] == AGO(2)
    assert me("DELETE", f"/medicines/{item}")["tracking"]["medicines"] == []


def test_adding_a_medicine_replaces_the_answer_none(me):
    revision = save(me.client, me.opened, no_medicines=True).json()["revision"]
    profile = me("POST", "/medicines", {"name": "Iron", "doses": [dose("")]})
    assert profile["answers"]["no_medicines"] is False and profile["revision"] == revision + 1
    assert me("POST", "/medicines", {"name": "Iron", "doses": [dose("")]}, 409)["detail"] == "twice"


@pytest.mark.parametrize(
    "body",
    [
        {"doses": [dose(start=AGO(-1))]}, {"doses": []}, {"doses": [dose(start=AGO(5)), dose("10 mg", AGO(9))]},
        {"doses": [dose(start=AGO(5))], "stopped": AGO(0), "end": AGO(9)}, {"doses": [dose()], "end": AGO(0)},
    ],
)  # fmt: skip
def test_impossible_dates_are_refused(me, body):
    me("POST", "/medicines", {"name": "Iron", **body}, 422)


def course(name="Iron", text="5 mg", noted=30, **more):
    return Course(id=name, name=name, doses=[Dose(dose=text, noted=TODAY - timedelta(days=noted))], **more)


def test_answers_lead_the_history_without_guessed_dates():
    follow = lambda courses, *meds: follow_answers(  # noqa: E731
        Answers(medicines=[{"name": n, "dose": d} for n, d in meds]), Tracking(medicines=courses)
    ).medicines
    (added,) = follow([], ("Iron", "5 mg"))
    assert added.doses[0].start is None and added.doses[0].noted == TODAY
    (stopped,) = follow([course()])
    assert stopped.stopped == TODAY and stopped.end is None
    (changed,) = follow([course()], ("Iron", "10 mg"))
    assert [d.dose for d in changed.doses] == ["5 mg", "10 mg"] and changed.doses[1].start is None
    assert follow([course(noted=0)]) == []
    past = course(stopped=TODAY)
    assert follow([past]) == [past]
    assert [c.stopped for c in follow([past], ("Iron", "5 mg"))] == [TODAY, None]


def test_a_profile_from_before_tracking_gets_its_medicines_once(me, monkeypatch):
    save(me.client, me.opened, medicines=[{"name": "Iron", "dose": ""}])
    store = profile_store.store
    with monkeypatch.context() as m:
        m.setattr(profile_store.ProfileStore, "_close", staticmethod(_close_old))
        save(me.client, me.opened, revision=1, medicines=[{"name": "Iron", "dose": ""}])
    assert me("GET", "")["tracking"]["medicines"] == []
    first = unlock(me.client).json()["profile"]["tracking"]["medicines"]
    assert [c["name"] for c in first] == ["Iron"]
    assert unlock(me.client).json()["profile"]["tracking"]["medicines"] == first and store.any()


def _close_old(record, key, contents):
    data = contents.model_dump_json(exclude={"tracking"}).encode()
    purpose = profile_store._purpose(record["id"], "contents")
    return {**record, "contents": profile_store._seal(key, data, purpose)}


def test_limits_hold(me, monkeypatch):
    monkeypatch.setitem(__import__("app.tracking").tracking.LIMITS, "readings", 1)
    me("POST", "/readings", reading())
    assert me("POST", "/readings", reading(), 409)["detail"] == "full"


def test_old_contents_open_without_tracking():
    assert Contents.model_validate_json("{}").tracking == Tracking()
    assert datetime.now().tzinfo is None
