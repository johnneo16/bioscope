"""Encrypted profiles, one file per person, on this computer only.

A random data key encrypts the contents. The password and the recovery code each
unlock a wrapped copy of that key. The name is the only readable part of a file.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import sys
import tempfile
import threading
import time
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import report_files
from .profile_models import Contents, Profile, Report, ReportRequest, SaveRequest, dated, points_of
from .topics import topics_for, unclear
from .tracking import TrackingError, follow_answers

VERSION = 1
SCRYPT = {"n": 2**17, "r": 8, "p": 1}
IDLE_SECONDS = 15 * 60
# No I, L, O, U, 0 or 1: they are easy to misread on paper.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
CODE_LENGTH = 24
FREE_TRIES = 5
WAIT_SECONDS = 30


class ProfileError(Exception):
    """`code` is a fixed word for the page. It never holds anything a person typed."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def folder() -> Path:
    if custom := os.getenv("BIOSCOPE_PROFILES"):
        return Path(custom)
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "BioScope 3D" / "profiles"
    return Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "bioscope-3d" / "profiles"


def _plain(text: str) -> str:
    return unicodedata.normalize("NFKC", text)


def _same_name(name: str) -> str:
    return " ".join(_plain(name).casefold().split())


def _tidy_code(code: str) -> str:
    return "".join(ch for ch in _plain(code).upper() if ch.isalnum())


def new_code() -> str:
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    return " ".join(raw[i : i + 4] for i in range(0, CODE_LENGTH, 4))


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


# One at a time: each run needs 128 MB on purpose, so that guessing is slow.
_scrypt_lock = threading.Lock()


def _derive(secret: str, salt: bytes, params: dict[str, int]) -> bytes:
    with _scrypt_lock:
        return hashlib.scrypt(secret.encode("utf-8"), salt=salt, dklen=32, maxmem=2**28, **params)


def _seal(key: bytes, data: bytes, purpose: str) -> dict[str, str]:
    nonce = secrets.token_bytes(12)
    return {"nonce": _b64(nonce), "data": _b64(AESGCM(key).encrypt(nonce, data, purpose.encode()))}


def _unseal(key: bytes, box: dict[str, str], purpose: str) -> bytes:
    return AESGCM(key).decrypt(base64.b64decode(box["nonce"]), base64.b64decode(box["data"]), purpose.encode())


def _purpose(profile_id: str, what: str) -> str:
    # Ties each box to its profile and use, so boxes cannot be swapped between files.
    return f"bioscope/{VERSION}/{profile_id}/{what}"


def _wrap(profile_id: str, what: str, secret: str, data_key: bytes) -> dict:
    salt = secrets.token_bytes(16)
    return {
        "scrypt": SCRYPT,
        "salt": _b64(salt),
        "box": _seal(_derive(secret, salt, SCRYPT), data_key, _purpose(profile_id, what)),
    }


def _unwrap(record: dict, what: str, secret: str) -> bytes | None:
    lock = record[what]
    key = _derive(secret, base64.b64decode(lock["salt"]), lock["scrypt"])
    try:
        return _unseal(key, lock["box"], _purpose(record["id"], what))
    except InvalidTag:
        return None


@dataclass
class Session:
    profile_id: str
    data_key: bytes
    used: float


class ProfileStore:
    def __init__(self) -> None:
        self._files = threading.RLock()
        self._sessions: dict[str, Session] = {}
        self._failures: dict[str, tuple[int, float]] = {}

    # --- files ---------------------------------------------------------------

    def _records(self) -> list[dict]:
        records = []
        for path in folder().glob("*.json"):
            try:
                record = json.loads(path.read_text("utf-8"))
                if record["id"] == path.stem and record["name"] and record["version"] == VERSION:
                    records.append(record)
            except (OSError, ValueError, KeyError, TypeError):
                continue  # One damaged file must not lock everybody else out.
        return records

    def _find(self, name: str) -> dict | None:
        return next((r for r in self._records() if _same_name(r["name"]) == _same_name(name)), None)

    def _read(self, profile_id: str) -> dict:
        try:
            return json.loads((folder() / f"{profile_id}.json").read_text("utf-8"))
        except FileNotFoundError:
            raise ProfileError("locked") from None
        except (OSError, ValueError):
            raise ProfileError("damaged") from None

    def _write(self, record: dict) -> None:
        home = folder()
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        # mkstemp makes the file readable by its owner only. The swap is all or nothing.
        handle, temporary = tempfile.mkstemp(dir=home, suffix=".part")
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as f:
                json.dump(record, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temporary, home / f"{record['id']}.json")
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    @staticmethod
    def _open(record: dict, key: bytes) -> Contents:
        try:
            return Contents.model_validate_json(
                _unseal(key, record["contents"], _purpose(record["id"], "contents"))
            )
        except (InvalidTag, ValueError, KeyError, TypeError):
            # `from None`: the cause could quote health answers in a log.
            raise ProfileError("damaged") from None

    @staticmethod
    def _close(record: dict, key: bytes, contents: Contents) -> dict:
        data = contents.model_dump_json().encode("utf-8")
        return {**record, "contents": _seal(key, data, _purpose(record["id"], "contents"))}

    @staticmethod
    def _view(record: dict, contents: Contents) -> Profile:
        return Profile(
            name=record["name"],
            answers=contents.answers,
            points=points_of(contents),
            topics=topics_for(contents.answers),
            unclear=unclear(contents.answers),
            tracking=contents.tracking,
            reports=contents.reports,
            step=contents.step,
            done=contents.done,
            revision=contents.revision,
        )

    # --- guessing ------------------------------------------------------------

    def _check_wait(self, name: str) -> None:
        count, last = self._failures.get(_same_name(name), (0, 0.0))
        if count >= FREE_TRIES and time.monotonic() - last < WAIT_SECONDS:
            raise ProfileError("wait")

    def _failed(self, name: str) -> None:
        if len(self._failures) > 1000:
            self._failures.clear()
        count, _ = self._failures.get(_same_name(name), (0, 0.0))
        self._failures[_same_name(name)] = (count + 1, time.monotonic())

    def _unlock_with(self, what: str, name: str, secret: str) -> tuple[dict, bytes]:
        self._check_wait(name)
        record = self._find(name)
        if record is None:
            # The same work as a real try, so the time does not tell which names exist.
            _derive(secret, b"0" * 16, SCRYPT)
            key = None
        else:
            key = _unwrap(record, what, secret)
        if record is None or key is None:
            self._failed(name)
            raise ProfileError("wrong")
        self._failures.pop(_same_name(name), None)
        return record, key

    # --- sessions ------------------------------------------------------------

    def _start(self, profile_id: str, key: bytes) -> str:
        token = secrets.token_urlsafe(32)
        with self._files:
            self._expire()
            self._sessions[token] = Session(profile_id, key, time.monotonic())
        return token

    def _expire(self) -> None:
        now = time.monotonic()
        self._sessions = {t: s for t, s in self._sessions.items() if now - s.used < IDLE_SECONDS}

    def _session(self, token: str) -> Session:
        self._expire()
        session = self._sessions.get(token)
        if session is None:
            raise ProfileError("locked")
        session.used = time.monotonic()
        return session

    def touch(self, token: str) -> None:
        with self._files:
            self._session(token)

    def lock(self, token: str) -> None:
        with self._files:
            self._sessions.pop(token, None)

    # --- what a person can do --------------------------------------------------

    def any(self) -> bool:
        return bool(self._records())

    def create(self, name: str, password: str) -> tuple[str, Profile, str]:
        with self._files:
            if self._find(name):
                raise ProfileError("name_taken")
        profile_id, key, code = secrets.token_hex(16), secrets.token_bytes(32), new_code()
        record = {
            "version": VERSION,
            "id": profile_id,
            "name": " ".join(_plain(name).split()),
            "password": _wrap(profile_id, "password", _plain(password), key),
            "code": _wrap(profile_id, "code", _tidy_code(code), key),
        }
        contents = Contents()
        with self._files:
            if self._find(name):
                raise ProfileError("name_taken")
            self._write(self._close(record, key, contents))
        return self._start(profile_id, key), self._view(record, contents), code

    def unlock(self, name: str, password: str) -> tuple[str, Profile]:
        record, key = self._unlock_with("password", name, _plain(password))
        profile = self._catch_up(record["id"], key)
        return self._start(record["id"], key), profile

    def _catch_up(self, profile_id: str, key: bytes) -> Profile:
        """Profiles from before tracking have medicines in their answers but no history yet."""
        with self._files:
            record = self._read(profile_id)
            contents = self._open(record, key)
            tracking = follow_answers(contents.answers, contents.tracking)
            if tracking is not contents.tracking:
                contents = contents.model_copy(update={"tracking": tracking})
                self._write(self._close(record, key, contents))
            report_files.tidy(folder(), profile_id, contents.reports)
            return self._view(record, contents)

    def recover(self, name: str, code: str, password: str) -> tuple[str, Profile, str]:
        """Sets a new password. The used code stops working and a new one replaces it."""
        record, key = self._unlock_with("code", name, _tidy_code(code))
        fresh = new_code()
        locks = {
            "password": _wrap(record["id"], "password", _plain(password), key),
            "code": _wrap(record["id"], "code", _tidy_code(fresh), key),
        }
        with self._files:
            # Read again: another window may have saved while the keys were made.
            record = {**self._read(record["id"]), **locks}
            self._open(record, key)  # A damaged file must not get new locks.
            self._write(record)
            profile = self._catch_up(record["id"], key)
            # Whoever knew the old password is out.
            self._sessions = {t: s for t, s in self._sessions.items() if s.profile_id != record["id"]}
        return self._start(record["id"], key), profile, fresh

    def get(self, token: str) -> Profile:
        with self._files:
            session = self._session(token)
            record = self._read(session.profile_id)
            return self._view(record, self._open(record, session.data_key))

    def save(self, token: str, request: SaveRequest) -> Profile:
        with self._files:
            session = self._session(token)
            record = self._read(session.profile_id)
            old = self._open(record, session.data_key)
            if request.revision != old.revision:
                raise ProfileError("changed_elsewhere")
            contents = Contents(
                answers=request.answers,
                since=dated(request.answers, old.since),
                step=request.step,
                done=request.done,
                revision=old.revision + 1,
                tracking=follow_answers(request.answers, old.tracking),
                reports=old.reports,
            )
            self._write(self._close(record, session.data_key, contents))
            return self._view(record, contents)

    def track(self, token: str, change: Callable[[Contents], Contents]) -> Profile:
        """One change to the history. It works on the newest file, so windows cannot undo each other."""
        with self._files:
            session = self._session(token)
            record = self._read(session.profile_id)
            try:
                contents = change(self._open(record, session.data_key))
            except TrackingError as error:
                raise ProfileError(error.code) from None
            self._write(self._close(record, session.data_key, contents))
            return self._view(record, contents)

    # --- reports -------------------------------------------------------------

    def _reports(self, token: str) -> tuple[Session, dict, Contents]:
        session = self._session(token)
        record = self._read(session.profile_id)
        return session, record, self._open(record, session.data_key)

    @staticmethod
    def _report(contents: Contents, report_id: str) -> Report:
        found = next((r for r in contents.reports if r.id == report_id), None)
        if found is None:
            raise ProfileError("gone")
        return found

    def add_report(self, token: str, about: ReportRequest, data: bytes) -> Profile:
        kind = report_files.type_of(data)
        if kind is None:
            raise ProfileError("file_type")
        if len(data) > report_files.MAX_FILE:
            raise ProfileError("file_size")
        with self._files:
            session, record, contents = self._reports(token)
            used = sum(r.size for r in contents.reports)
            if len(contents.reports) >= report_files.MAX_COUNT or used + len(data) > report_files.MAX_ALL:
                raise ProfileError("full")
            report = Report(
                id=secrets.token_hex(8), **about.model_dump(), added=date.today(), type=kind, size=len(data)
            )
            # The file first, so that the list never names one that is not there.
            try:
                report_files.write(folder(), record["id"], report.id, session.data_key, data)
                contents = contents.model_copy(update={"reports": [*contents.reports, report]})
                self._write(self._close(record, session.data_key, contents))
            except OSError:
                report_files.remove(folder(), record["id"], report.id)
                raise ProfileError("disk") from None
            return self._view(record, contents)

    def set_report(self, token: str, report_id: str, about: ReportRequest) -> Profile:
        with self._files:
            session, record, contents = self._reports(token)
            new = self._report(contents, report_id).model_copy(update=dict(about))
            reports = [new if r.id == report_id else r for r in contents.reports]
            contents = contents.model_copy(update={"reports": reports})
            self._write(self._close(record, session.data_key, contents))
            return self._view(record, contents)

    def remove_report(self, token: str, report_id: str) -> Profile:
        with self._files:
            session, record, contents = self._reports(token)
            self._report(contents, report_id)
            reports = [r for r in contents.reports if r.id != report_id]
            contents = contents.model_copy(update={"reports": reports})
            self._write(self._close(record, session.data_key, contents))
            report_files.remove(folder(), record["id"], report_id)
            return self._view(record, contents)

    def read_report(self, token: str, report_id: str) -> bytes:
        with self._files:
            session, record, contents = self._reports(token)
            self._report(contents, report_id)
            data = report_files.read(folder(), record["id"], report_id, session.data_key)
        if data is None:
            raise ProfileError("file_damaged")
        return data

    def pack_reports(self, token: str) -> bytes:
        with self._files:
            session, record, contents = self._reports(token)
            files = [
                (r, report_files.read(folder(), record["id"], r.id, session.data_key)) for r in contents.reports
            ]
        # A copy that silently misses a file would be trusted as complete.
        if any(data is None for _, data in files):
            raise ProfileError("file_damaged")
        return report_files.pack(files)

    def _confirm(self, token: str, password: str) -> tuple[Session, dict]:
        with self._files:
            session = self._session(token)
            record = self._read(session.profile_id)
        self._unlock_with("password", record["name"], _plain(password))
        return session, record

    def replace_code(self, token: str, password: str) -> str:
        session, record = self._confirm(token, password)
        fresh = new_code()
        lock = _wrap(record["id"], "code", _tidy_code(fresh), session.data_key)
        with self._files:
            self._write({**self._read(record["id"]), "code": lock})
        return fresh

    def delete(self, token: str, password: str) -> None:
        _, record = self._confirm(token, password)
        with self._files:
            # The key first: without it, nothing else can be opened.
            (folder() / f"{record['id']}.json").unlink(missing_ok=True)
            report_files.remove_all(folder(), record["id"])
            self._sessions = {t: s for t, s in self._sessions.items() if s.profile_id != record["id"]}


store = ProfileStore()
