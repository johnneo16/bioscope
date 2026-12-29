from __future__ import annotations

import io
import json
import logging
import os
import stat
import time
import zipfile
from datetime import date, timedelta
from urllib.parse import quote

import pytest

from app import profile_store, report_files

from test_profiles import PASSWORD, auth, client, make, save, unlock  # noqa: F401

PDF = b"%PDF-1.4\nHaemoglobin 9.1 Zebra\n%%EOF"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40


def about(title="Blood test", kind="lab", day="2026-03-04"):
    return {"title": title, "kind": kind, "day": day}


@pytest.fixture
def me(client):  # noqa: F811
    opened = make(client)

    def add(data=PDF, status=200, who=opened, **fields):
        headers = {**auth(who), "X-Report": quote(json.dumps(about(**fields)))}
        res = client.post("/api/profiles/me/reports", content=data, headers=headers)
        assert res.status_code == status, res.text
        return res.json()

    add.opened, add.client = opened, client
    add.call = lambda method, path="", body=None: client.request(
        method, f"/api/profiles/me/reports{path}", json=body, headers=auth(opened)
    )
    return add


def stored(tmp_path):
    return sorted((tmp_path / "profiles").glob("*.reports/*"))


def test_a_report_comes_back_unchanged_after_locking(me):
    me()
    opened = unlock(me.client).json()
    (report,) = opened["profile"]["reports"]
    assert (report["title"], report["kind"], report["day"]) == ("Blood test", "lab", "2026-03-04")
    assert (report["type"], report["size"], report["added"]) == ("pdf", len(PDF), date.today().isoformat())
    res = me.client.get(f"/api/profiles/me/reports/{report['id']}", headers=auth(opened))
    assert res.content == PDF
    assert res.headers["cache-control"] == "no-store"
    assert res.headers["content-type"] == "application/octet-stream"
    assert res.headers["content-disposition"] == "attachment"


def test_nothing_about_a_report_is_readable_on_disk_or_logged(me, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    me(title="Zebra letter")
    (path,) = stored(tmp_path)
    everything = b"".join(p.read_bytes() for p in (tmp_path / "profiles").rglob("*") if p.is_file())
    for secret in (b"Haemoglobin", b"%PDF", b"Zebra", b"Blood"):
        assert secret not in everything
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700
    assert "Zebra" not in caplog.text and quote("Zebra letter") not in caplog.text


@pytest.mark.parametrize("data", [b"", b"hello", b"<html><script>", b"PK\x03\x04", b"MZ" + b"0" * 2000 + b"%PDF-"])
def test_only_pdfs_and_pictures_are_stored(me, tmp_path, data):
    assert me(data, status=415)["detail"] == "file_type"
    assert stored(tmp_path) == []


def test_pictures_are_known_by_their_first_bytes():
    assert report_files.type_of(PNG) == "png"
    assert report_files.type_of(b"\xff\xd8\xff\xe0") == "jpeg"
    assert report_files.type_of(b"RIFF1234WEBPVP8 ") == "webp"
    assert report_files.type_of(b"\0\0\0\x18ftypheic") == "heic"
    assert report_files.type_of(b"\0\0\0\x18ftypisom") is None


def test_too_large_or_too_many_is_refused(me, monkeypatch, tmp_path):
    monkeypatch.setattr("app.profile_routes.MAX_FILE", 100)
    assert me(PDF + b"0" * 100, status=413)["detail"] == "file_size"
    monkeypatch.setattr(report_files, "MAX_ALL", len(PDF) + 1)
    me()
    assert me(status=409)["detail"] == "full"
    monkeypatch.setattr(report_files, "MAX_ALL", 10**9)
    monkeypatch.setattr(report_files, "MAX_COUNT", 1)
    assert me(status=409)["detail"] == "full"
    assert len(stored(tmp_path)) == 1


@pytest.mark.parametrize(
    "fields",
    [{"title": " "}, {"title": "x" * 81}, {"kind": "tumour"}, {"day": (date.today() + timedelta(2)).isoformat()}],
)
def test_wrong_details_are_refused_without_repeating_them(me, tmp_path, fields):
    assert me(status=422, **fields) == {"detail": "invalid"}
    assert stored(tmp_path) == []


def test_details_can_be_corrected_and_the_date_can_be_unknown(me):
    report = me()["reports"][0]
    res = me.call("PUT", f"/{report['id']}", about("Scan of the knee", "scan", None)).json()
    assert res["reports"] == [{**report, "title": "Scan of the knee", "kind": "scan", "day": None}]
    assert me.call("PUT", "/nothing", about()).status_code == 404


def test_deleting_a_report_removes_the_file(me, tmp_path):
    first = me()["reports"][0]
    second = me(PNG, title="Rash")["reports"][1]
    assert [r["id"] for r in me.call("DELETE", f"/{first['id']}").json()["reports"]] == [second["id"]]
    assert [p.stem for p in stored(tmp_path)] == [second["id"]]
    assert me.call("GET", f"/{first['id']}").status_code == 404
    assert me.call("DELETE", f"/{first['id']}").status_code == 404


def test_deleting_the_profile_removes_every_file(me, tmp_path):
    me()
    res = me.client.post("/api/profiles/me/delete", json={"password": PASSWORD}, headers=auth(me.opened))
    assert res.status_code == 204
    assert list((tmp_path / "profiles").iterdir()) == []


def test_saving_answers_or_history_keeps_the_reports(me):
    me()
    assert len(save(me.client, me.opened, conditions=["asthma"]).json()["reports"]) == 1
    reading = {"kind": "pulse", "value": 70, "lower": None, "at": f"{date.today() - timedelta(1)}T08:00"}
    res = me.client.post("/api/profiles/me/readings", json=reading, headers=auth(me.opened))
    assert len(res.json()["reports"]) == 1


def test_another_person_cannot_reach_a_report(me):
    report = me()["reports"][0]
    other = make(me.client, name="Ben")
    assert me.client.get(f"/api/profiles/me/reports/{report['id']}", headers=auth(other)).status_code == 404
    assert me.client.get(f"/api/profiles/me/reports/{report['id']}").status_code == 401
    assert me(who={"token": "wrong"}, status=401) == {"detail": "locked"}


def test_a_changed_or_swapped_file_is_never_shown(me, tmp_path):
    a = me()["reports"][0]
    b = me(PNG)["reports"][1]
    home = stored(tmp_path)[0].parent
    good = (home / f"{a['id']}.bin").read_bytes()
    (home / f"{a['id']}.bin").write_bytes((home / f"{b['id']}.bin").read_bytes())
    assert me.call("GET", f"/{a['id']}").json() == {"detail": "file_damaged"}
    assert me.call("GET").json() == {"detail": "file_damaged"}
    (home / f"{a['id']}.bin").write_bytes(good)
    assert me.call("GET", f"/{a['id']}").content == PDF


def test_a_failed_save_leaves_no_file_and_no_entry(me, tmp_path, monkeypatch):
    def full(*_):
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(profile_store.ProfileStore, "_write", full)
        assert me(status=507)["detail"] == "disk"
    assert stored(tmp_path) == []
    assert me.client.get("/api/profiles/me", headers=auth(me.opened)).json()["reports"] == []


def test_old_leftovers_are_cleared_on_unlock_and_new_ones_wait(me, tmp_path):
    me()
    (known,) = stored(tmp_path)
    old, new = known.parent / "old.bin", known.parent / "new.part"
    old.write_bytes(b"x")
    new.write_bytes(b"x")
    ago = time.time() - 7200
    os.utime(old, (ago, ago))
    os.utime(known, (ago, ago))
    unlock(me.client)
    assert stored(tmp_path) == sorted([known, new])


def test_copies_of_all_files_have_safe_and_different_names(me):
    me(title="../../etc/Blood: test")
    me(title="../../etc/Blood: test")
    me(PNG, title="Rash", day=None)
    archive = zipfile.ZipFile(io.BytesIO(me.call("GET").content))
    assert archive.namelist() == ["2026-03-04 etc Blood test.pdf", "2026-03-04 etc Blood test (2).pdf", "Rash.png"]
    assert archive.read("Rash.png") == PNG


def test_the_recovery_code_opens_the_reports_too(me):
    report = me()["reports"][0]
    body = {"name": "Asha", "code": me.opened["recovery_code"], "password": "another long password"}
    opened = me.client.post("/api/profiles/recover", json=body).json()
    assert me.client.get(f"/api/profiles/me/reports/{report['id']}", headers=auth(opened)).content == PDF
