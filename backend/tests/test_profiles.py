from __future__ import annotations

import logging
import stat
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app import profile_store
from app.engine import load_graph
from app.main import app
from app.profile_models import Answers, load_catalog

PASSWORD = "correct horse battery"
ORGANS = {"heart", "lungs", "liver", "stomach", "kidneys"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("BIOSCOPE_PROFILES", str(tmp_path / "profiles"))
    monkeypatch.setattr(profile_store, "SCRYPT", {"n": 2**10, "r": 8, "p": 1})
    profile_store.store.__init__()
    return TestClient(app, base_url="http://localhost")


def make(client, name="Asha", password=PASSWORD):
    res = client.post("/api/profiles", json={"name": name, "password": password, "adult": True})
    assert res.status_code == 200, res.text
    return res.json()


def auth(opened):
    return {"Authorization": f"Bearer {opened['token']}"}


def save(client, opened, revision=0, step=1, done=False, **answers):
    return client.put(
        "/api/profiles/me",
        json={"answers": answers, "step": step, "done": done, "revision": revision},
        headers=auth(opened),
    )


def unlock(client, name="Asha", password=PASSWORD):
    return client.post("/api/profiles/unlock", json={"name": name, "password": password})


def files(tmp_path):
    return list((tmp_path / "profiles").iterdir())


def test_a_profile_survives_locking_and_opens_with_its_password(client):
    opened = make(client)
    assert save(client, opened, conditions=["asthma"], step=2).status_code == 200
    assert client.post("/api/profiles/lock", headers=auth(opened)).status_code == 204
    assert client.get("/api/profiles/me", headers=auth(opened)).status_code == 401
    again = unlock(client, name=" ASHA ").json()
    assert again["profile"]["answers"]["conditions"] == ["asthma"]
    assert again["profile"]["step"] == 2 and not again["profile"]["done"]
    assert again["recovery_code"] is None


def test_nothing_but_the_name_is_readable_in_the_file(client, tmp_path):
    opened = make(client)
    save(client, opened, conditions=["asthma"], allergies=["Penicillin"], birth_year=1984)
    (path,) = files(tmp_path)
    text = path.read_text()
    assert "Asha" in text
    for secret in ("asthma", "Penicillin", "1984", PASSWORD, opened["recovery_code"], opened["token"]):
        assert secret not in text
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700


def test_nothing_private_is_logged(client, caplog):
    caplog.set_level(logging.DEBUG)
    opened = make(client)
    save(client, opened, conditions=["asthma"], other_conditions=["Zebra illness"])
    save(client, opened, revision=9, other_conditions=["Zebra illness"])
    unlock(client, password="a wrong password")
    for secret in ("Zebra", "asthma", PASSWORD, "a wrong password", opened["token"], opened["recovery_code"]):
        assert secret not in caplog.text


def test_wrong_password_and_unknown_name_look_the_same(client):
    make(client)
    wrong, unknown = unlock(client, password="not the password"), unlock(client, name="Nobody")
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json()) == (403, {"detail": "wrong"})


def test_repeated_wrong_passwords_must_wait(client, monkeypatch):
    make(client)
    for _ in range(profile_store.FREE_TRIES):
        assert unlock(client, password="not the password").status_code == 403
    assert unlock(client).status_code == 429
    monkeypatch.setattr(profile_store, "WAIT_SECONDS", 0)
    assert unlock(client).status_code == 200


def test_recovery_code_sets_a_new_password_and_is_replaced(client):
    opened = make(client)
    save(client, opened, conditions=["asthma"])
    typed = opened["recovery_code"].lower().replace(" ", "-")
    body = {"name": "Asha", "code": typed, "password": "another long password"}
    recovered = client.post("/api/profiles/recover", json=body)
    assert recovered.status_code == 200
    assert recovered.json()["profile"]["answers"]["conditions"] == ["asthma"]
    assert recovered.json()["recovery_code"] != opened["recovery_code"]
    assert client.get("/api/profiles/me", headers=auth(opened)).status_code == 401
    assert unlock(client).status_code == 403
    assert unlock(client, password="another long password").status_code == 200
    assert client.post("/api/profiles/recover", json=body).status_code == 403


def test_a_new_recovery_code_needs_the_password_and_ends_the_old_one(client):
    opened = make(client)
    url = "/api/profiles/me/recovery-code"
    assert client.post(url, json={"password": "wrong"}, headers=auth(opened)).status_code == 403
    fresh = client.post(url, json={"password": PASSWORD}, headers=auth(opened)).json()["recovery_code"]
    body = {"name": "Asha", "password": "another long password"}
    assert client.post("/api/profiles/recover", json={**body, "code": opened["recovery_code"]}).status_code == 403
    assert client.post("/api/profiles/recover", json={**body, "code": fresh}).status_code == 200


def test_two_people_have_separate_profiles(client):
    a, b = make(client, "Asha"), make(client, "Ben", "a different password")
    save(client, a, conditions=["asthma"])
    assert client.get("/api/profiles/me", headers=auth(b)).json()["answers"]["conditions"] == []
    assert unlock(client, "Ben", PASSWORD).status_code == 403
    res = client.post("/api/profiles", json={"name": "asha", "password": PASSWORD, "adult": True})
    assert (res.status_code, res.json()["detail"]) == (409, "name_taken")


def test_fifteen_idle_minutes_lock_the_profile(client, monkeypatch):
    opened = make(client)
    now = profile_store.time.monotonic()
    monkeypatch.setattr(profile_store.time, "monotonic", lambda: now + 14 * 60)
    assert client.post("/api/profiles/me/touch", headers=auth(opened)).status_code == 204
    monkeypatch.setattr(profile_store.time, "monotonic", lambda: now + 28 * 60)
    assert client.get("/api/profiles/me", headers=auth(opened)).status_code == 200
    monkeypatch.setattr(profile_store.time, "monotonic", lambda: now + 43 * 60 + 1)
    assert client.get("/api/profiles/me", headers=auth(opened)).status_code == 401
    assert not profile_store.store._sessions


def test_two_windows_cannot_overwrite_each_other(client):
    opened = make(client)
    assert save(client, opened, conditions=["asthma"]).json()["revision"] == 1
    stale = save(client, opened, revision=0, conditions=["diabetes"])
    assert (stale.status_code, stale.json()["detail"]) == (409, "changed_elsewhere")


def test_delete_needs_the_password_and_leaves_no_file(client, tmp_path):
    opened = make(client)
    url = "/api/profiles/me/delete"
    assert client.post(url, json={"password": "wrong"}, headers=auth(opened)).status_code == 403
    assert len(files(tmp_path)) == 1
    assert client.post(url, json={"password": PASSWORD}, headers=auth(opened)).status_code == 204
    assert files(tmp_path) == []
    assert client.get("/api/profiles/me", headers=auth(opened)).status_code == 401
    assert not client.get("/api/profiles/status").json()["any"]


def test_boxes_cannot_be_swapped_between_profiles(client, tmp_path):
    make(client, "Asha"), make(client, "Ben")
    records = {r["name"]: r for r in profile_store.store._records()}
    profile_store.store._write({**records["Asha"], "contents": records["Ben"]["contents"]})
    assert (unlock(client).status_code, unlock(client).json()["detail"]) == (500, "damaged")
    assert unlock(client, "Ben").status_code == 200


def test_a_damaged_file_does_not_lock_out_others(client, tmp_path):
    make(client)
    (tmp_path / "profiles" / "broken.json").write_text("{")
    assert unlock(client).status_code == 200


def test_only_this_computer_can_reach_profiles(client):
    away = TestClient(app, base_url="http://192.168.1.20:8000")
    assert away.get("/api/profiles/status").status_code == 403
    assert away.get("/api/regions").status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"name": "Asha", "password": PASSWORD},
        {"name": "Asha", "password": PASSWORD, "adult": False},
        {"name": "Asha", "password": "short", "adult": True},
        {"name": "  ", "password": PASSWORD, "adult": True},
    ],
)
def test_a_profile_needs_an_adult_a_name_and_a_long_password(client, body):
    assert client.post("/api/profiles", json=body).status_code == 422


@pytest.mark.parametrize(
    "answers",
    [
        {"birth_year": date.today().year - 17},
        {"conditions": ["made_up"]},
        {"conditions": ["asthma"], "no_conditions": True},
        {"allergies": ["Penicillin"], "no_allergies": True},
        {"weight_kg": 4},
        {"diagnosis": "x"},
    ],
)
def test_impossible_answers_are_refused(client, answers):
    opened = make(client)
    assert save(client, opened, **answers).status_code == 422
    assert client.get("/api/profiles/me", headers=auth(opened)).json()["revision"] == 0


def test_a_missing_answer_is_never_a_no(client):
    opened = make(client)
    assert save(client, opened).json()["points"] == []
    points = save(client, opened, revision=1, no_conditions=True, smoking="no").json()["points"]
    assert [p["label"] for p in points] == ["None of the listed conditions", "Does not smoke"]


def test_points_keep_their_date_until_the_answer_changes(client, monkeypatch):
    opened = make(client)
    save(client, opened, conditions=["asthma"], weight_kg=70)

    class Later(date):
        @classmethod
        def today(cls):
            return date.today() + timedelta(days=30)

    monkeypatch.setattr("app.profile_models.date", Later)
    points = save(client, opened, revision=1, conditions=["asthma"], weight_kg=72.5).json()["points"]
    since = {p["label"]: p["since"] for p in points}
    assert since == {
        "Weighs 72.5 kg": str(date.today() + timedelta(days=30)),
        "Asthma": str(date.today()),
    }


def test_catalog_only_lights_organs_the_body_has():
    regions = {r.id for r in load_graph().regions}
    for c in load_catalog().conditions:
        assert c.body in {None, "whole"} | (ORGANS & regions), c.id


def test_every_answer_field_makes_a_point(client):
    full = {
        "birth_year": 1984, "sex": "female", "pregnant": "no", "height_cm": 162, "weight_kg": 60,
        "conditions": ["asthma"], "other_conditions": ["Migraine"], "family": ["stroke"],
        "medicines": [{"name": "Amlodipine", "dose": "5 mg"}], "blood_thinner": "unsure",
        "allergies": ["Penicillin"], "smoking": "past", "alcohol": "some", "active_days": "1-2", "sleep": "6_to_8",
    }  # fmt: skip
    assert set(full) == {f for f in Answers.model_fields if not f.startswith("no_")}
    points = save(client, make(client), **full).json()["points"]
    assert {p["id"].split(":")[0] for p in points} == set(full)
