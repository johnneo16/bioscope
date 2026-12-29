"""The bytes of stored reports. They are kept and given back, and never read for meaning.

Each file is encrypted with the data key of its profile, in a folder next to the profile file.
"""

from __future__ import annotations

import io
import os
import secrets
import shutil
import tempfile
import time
import zipfile
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .profile_models import Report

MAX_FILE = 25 * 2**20
MAX_ALL = 500 * 2**20
MAX_COUNT = 500
# Another window may be between writing a file and listing it.
LEFTOVER_SECONDS = 3600
EXTENSIONS = {"pdf": "pdf", "jpeg": "jpg", "png": "png", "webp": "webp", "heic": "heic"}


def type_of(data: bytes) -> str | None:
    """Goes by the first bytes, because a file name can say anything."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[4:8] == b"ftyp" and data[8:12] in {b"heic", b"heix", b"heim", b"heis", b"hevc", b"mif1", b"msf1"}:
        return "heic"
    if b"%PDF-" in data[:1024]:
        return "pdf"
    return None


def _home(profiles: Path, profile_id: str) -> Path:
    return profiles / f"{profile_id}.reports"


def _purpose(profile_id: str, report_id: str) -> bytes:
    # A file cannot be swapped with another one, or moved to another profile.
    return f"bioscope/1/{profile_id}/report/{report_id}".encode()


def write(profiles: Path, profile_id: str, report_id: str, key: bytes, data: bytes) -> None:
    home = _home(profiles, profile_id)
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    nonce = secrets.token_bytes(12)
    sealed = AESGCM(key).encrypt(nonce, data, _purpose(profile_id, report_id))
    handle, temporary = tempfile.mkstemp(dir=home, suffix=".part")
    try:
        with os.fdopen(handle, "wb") as f:
            f.write(nonce + sealed)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temporary, home / f"{report_id}.bin")
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def read(profiles: Path, profile_id: str, report_id: str, key: bytes) -> bytes | None:
    """None if the file is missing or was changed outside the app."""
    try:
        raw = (_home(profiles, profile_id) / f"{report_id}.bin").read_bytes()
        return AESGCM(key).decrypt(raw[:12], raw[12:], _purpose(profile_id, report_id))
    except (OSError, InvalidTag, ValueError):
        return None


def remove(profiles: Path, profile_id: str, report_id: str) -> None:
    (_home(profiles, profile_id) / f"{report_id}.bin").unlink(missing_ok=True)


def remove_all(profiles: Path, profile_id: str) -> None:
    shutil.rmtree(_home(profiles, profile_id), ignore_errors=True)


def tidy(profiles: Path, profile_id: str, reports: list[Report]) -> None:
    """Clears what an interrupted save or delete left behind."""
    known = {f"{r.id}.bin" for r in reports}
    for path in _home(profiles, profile_id).glob("*"):
        try:
            if path.name not in known and time.time() - path.stat().st_mtime > LEFTOVER_SECONDS:
                path.unlink()
        except OSError:
            continue


def _file_name(report: Report) -> str:
    title = "".join(ch if ch.isalnum() or ch in " -_()," else " " for ch in report.title)
    return " ".join(f"{report.day or ''} {title}".split()) or "Report"


def pack(files: list[tuple[Report, bytes]]) -> bytes:
    out = io.BytesIO()
    used: set[str] = set()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as archive:
        for report, data in files:
            base = name = _file_name(report)
            count = 1
            # The Mac treats upper and lower case as the same name.
            while f"{name}.{report.type}".casefold() in used:
                count += 1
                name = f"{base} ({count})"
            used.add(f"{name}.{report.type}".casefold())
            archive.writestr(f"{name}.{EXTENSIONS[report.type]}", data)
    return out.getvalue()
