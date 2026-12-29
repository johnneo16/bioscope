"""HTTP addresses for the health profile. They answer only on this computer."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response

from . import tracking
from .engine import UnknownRegionError, UnknownSymptomError
from .profile_models import (
    CheckRequest,
    CheckStatus,
    CodeResponse,
    CourseRequest,
    CreateRequest,
    LoginRequest,
    Opened,
    PasswordRequest,
    Profile,
    ReadingRequest,
    RecoverRequest,
    RelatedRequest,
    RelatedResponse,
    SaveRequest,
    StatusResponse,
    load_catalog,
)
from .profile_store import ProfileError, store
from .topics import related

LOCAL = {"localhost", "127.0.0.1", "::1"}
STATUS = {"locked": 401, "wrong": 403, "name_taken": 409, "changed_elsewhere": 409, "wait": 429, "damaged": 500}
# Words from `tracking.py`.
STATUS |= {"gone": 404, "full": 409, "twice": 409, "dates": 422, "unfinished": 422}


def only_here(request: Request, response: Response) -> None:
    # Passwords must not cross a network unencrypted, and another site must not reach
    # this address under its own name.
    if request.url.hostname not in LOCAL:
        raise HTTPException(403, "only_on_this_computer")
    response.headers["Cache-Control"] = "no-store"


def answers():
    try:
        yield
    except ProfileError as error:
        raise HTTPException(STATUS[error.code], error.code) from None


def bearer(authorization: Annotated[str, Header()] = "") -> str:
    kind, _, token = authorization.partition(" ")
    if kind != "Bearer" or not token:
        raise HTTPException(401, "locked")
    return token


Token = Annotated[str, Depends(bearer)]
router = APIRouter(prefix="/api/profiles", dependencies=[Depends(only_here), Depends(answers)])


@router.get("/status")
def status() -> StatusResponse:
    return StatusResponse(any=store.any(), catalog=load_catalog())


@router.post("")
def create(body: CreateRequest) -> Opened:
    token, profile, code = store.create(body.name, body.password.get_secret_value())
    return Opened(token=token, profile=profile, recovery_code=code)


@router.post("/unlock")
def unlock(body: LoginRequest) -> Opened:
    token, profile = store.unlock(body.name, body.password.get_secret_value())
    return Opened(token=token, profile=profile)


@router.post("/recover")
def recover(body: RecoverRequest) -> Opened:
    token, profile, code = store.recover(
        body.name, body.code.get_secret_value(), body.password.get_secret_value()
    )
    return Opened(token=token, profile=profile, recovery_code=code)


@router.post("/lock", status_code=204)
def lock(token: Token) -> None:
    store.lock(token)


@router.post("/me/touch", status_code=204)
def touch(token: Token) -> None:
    store.touch(token)


@router.get("/me")
def me(token: Token) -> Profile:
    return store.get(token)


@router.put("/me")
def save(body: SaveRequest, token: Token) -> Profile:
    return store.save(token, body)


@router.post("/me/related")
def related_topics(body: RelatedRequest, token: Token) -> RelatedResponse:
    """Topics that link the open profile to the symptom on screen. The symptom is not saved."""
    found = related(store.get(token).answers, body.region_id, [*body.sensations, *body.associated])
    return RelatedResponse(topics=found)


@router.post("/me/checks")
def add_check(body: CheckRequest, token: Token) -> Profile:
    try:
        return store.track(token, lambda c: tracking.add_check(c, body))
    except (UnknownRegionError, UnknownSymptomError):
        raise HTTPException(422, "invalid") from None


@router.put("/me/checks/{item_id}")
def set_check(item_id: str, body: CheckStatus, token: Token) -> Profile:
    return store.track(token, lambda c: tracking.set_check(c, item_id, body))


@router.post("/me/readings")
def add_reading(body: ReadingRequest, token: Token) -> Profile:
    return store.track(token, lambda c: tracking.add_reading(c, body))


@router.post("/me/medicines")
def add_medicine(body: CourseRequest, token: Token) -> Profile:
    return store.track(token, lambda c: tracking.add_medicine(c, body))


@router.put("/me/medicines/{item_id}")
def set_medicine(item_id: str, body: CourseRequest, token: Token) -> Profile:
    return store.track(token, lambda c: tracking.set_medicine(c, item_id, body))


@router.delete("/me/{kind}/{item_id}")
def remove(kind: Literal["checks", "readings", "medicines"], item_id: str, token: Token) -> Profile:
    return store.track(token, lambda c: tracking.remove(c, kind, item_id))


@router.post("/me/recovery-code")
def recovery_code(body: PasswordRequest, token: Token) -> CodeResponse:
    return CodeResponse(recovery_code=store.replace_code(token, body.password.get_secret_value()))


@router.post("/me/delete", status_code=204)
def delete(body: PasswordRequest, token: Token) -> None:
    store.delete(token, body.password.get_secret_value())
