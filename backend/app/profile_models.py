"""The health profile: what a person may answer, and the dated health points made from it."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, NaiveDatetime, SecretStr, StringConstraints, field_validator, model_validator

from .models import AnalyzeRequest, Duration, Onset, Sensation, Side, Strict, TriageLevel

CATALOG_PATH = Path(__file__).parent / "data" / "health_points.json"
ADULT = 18
STEPS = 6

YesNo = Literal["yes", "no", "unsure"]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Password = Annotated[SecretStr, Field(min_length=12, max_length=200)]


class Condition(Strict):
    id: str
    label: str
    body: str | None
    common: bool
    also: list[str] = Field(exclude=True)


class FamilyCondition(Strict):
    id: str
    label: str


class Range(Strict):
    min: float
    max: float


class Measurement(Range):
    """The limits catch typing mistakes. They say nothing about what is healthy."""

    id: str
    label: str
    unit: str
    lower: Range | None
    # The least the chart shows from top to bottom, so small changes do not look big.
    span: float


class ReportKind(Strict):
    id: str
    label: str


class Catalog(Strict):
    about: str = Field(exclude=True)
    conditions: list[Condition]
    family: list[FamilyCondition]
    different: list[str] = Field(exclude=True)
    measurements: list[Measurement]
    report_kinds: list[ReportKind]


@lru_cache
def load_catalog() -> Catalog:
    return Catalog.model_validate(json.loads(CATALOG_PATH.read_text("utf-8")))


class Medicine(Strict):
    name: Text
    dose: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""


class Answers(Strict):
    """None, or an empty list without its `no_…` mark, means "not answered". It never means "no"."""

    birth_year: int | None = None
    sex: Literal["female", "male", "intersex"] | None = None
    pregnant: YesNo | None = None
    height_cm: float | None = Field(None, ge=50, le=260)
    weight_kg: float | None = Field(None, ge=20, le=400)

    conditions: list[str] = Field([], max_length=40)
    other_conditions: list[Text] = Field([], max_length=40)
    no_conditions: bool = False
    family: list[str] = Field([], max_length=40)
    no_family: bool = False

    medicines: list[Medicine] = Field([], max_length=60)
    no_medicines: bool = False
    blood_thinner: YesNo | None = None
    allergies: list[Text] = Field([], max_length=60)
    no_allergies: bool = False

    smoking: Literal["no", "past", "yes"] | None = None
    alcohol: Literal["none", "some", "most"] | None = None
    active_days: Literal["0", "1-2", "3-4", "5-7"] | None = None
    sleep: Literal["under_6", "6_to_8", "over_8"] | None = None

    @field_validator("birth_year")
    @classmethod
    def adult(cls, year: int | None) -> int | None:
        if year is not None and not date.today().year - 120 <= year <= date.today().year - ADULT:
            raise ValueError("BioScope profiles are for people aged 18 or over")
        return year

    @model_validator(mode="after")
    def consistent(self) -> Answers:
        catalog = load_catalog()
        if unknown := set(self.conditions) - {c.id for c in catalog.conditions}:
            raise ValueError(f"unknown conditions: {len(unknown)}")
        if unknown := set(self.family) - {c.id for c in catalog.family}:
            raise ValueError(f"unknown family conditions: {len(unknown)}")
        for none, given in (
            (self.no_conditions, self.conditions or self.other_conditions),
            (self.no_family, self.family),
            (self.no_medicines, self.medicines),
            (self.no_allergies, self.allergies),
        ):
            if none and given:
                raise ValueError("an answer cannot be both 'none' and a list")
        return self


class Point(Strict):
    id: str
    label: str
    group: Literal["about", "conditions", "family", "medicines", "allergies", "lifestyle"]
    body: str | None = None
    since: date


class Check(Strict):
    """A symptom check the person chose to keep. The text they typed is never part of it."""

    id: str
    at: NaiveDatetime
    region_id: str
    side: Side | None
    sensations: list[Sensation]
    associated: list[str]
    onset: Onset | None
    duration: Duration | None
    # The result on that day. It says nothing about today.
    level: TriageLevel
    # Both empty means the person has not said.
    still: date | None = None
    gone: date | None = None


class Reading(Strict):
    id: str
    kind: str
    value: float
    lower: float | None = None
    at: NaiveDatetime


class Dose(Strict):
    dose: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""
    # None means the person has not said. `noted` is the day the app was told.
    start: date | None = None
    noted: date


class Course(Strict):
    """One medicine over time. The last dose is the current one."""

    id: str
    name: Text
    doses: list[Dose] = Field(min_length=1, max_length=100)
    # The day the app was told it was stopped, and the day it was, if the person said.
    stopped: date | None = None
    end: date | None = None


class Tracking(Strict):
    checks: list[Check] = []
    readings: list[Reading] = []
    medicines: list[Course] = []


class ReportRequest(Strict):
    """What the person says about a file. The app never reads the file to fill it in."""

    title: Text
    kind: Annotated[str, Field(max_length=20)]
    # The date on the report. None means the person has not said.
    day: date | None = None

    @model_validator(mode="after")
    def known(self) -> ReportRequest:
        if self.kind not in {k.id for k in load_catalog().report_kinds}:
            raise ValueError("unknown kind of report")
        _not_later(self.day)
        return self


class Report(Strict):
    """A stored file. Its bytes are encrypted in a file of their own (`report_files.py`)."""

    id: str
    title: Text
    kind: str
    day: date | None = None
    added: date
    type: Literal["pdf", "jpeg", "png", "webp", "heic"]
    size: int


class Contents(Strict):
    """Everything inside the encrypted part of a profile file."""

    answers: Answers = Answers()
    since: dict[str, date] = {}
    # The onboarding screen to return to, and whether the last one was confirmed.
    step: int = Field(0, ge=0, lt=STEPS)
    done: bool = False
    revision: int = 0
    tracking: Tracking = Tracking()
    reports: list[Report] = []


class Source(Strict):
    title: str
    url: str


class Topic(Strict):
    """Something to raise with a doctor. Never a statement that the person has it."""

    id: str
    title: str
    because: str
    ask: str
    see: str
    source: Source
    # The health points behind it.
    points: list[str]
    # Advice from the source that may be more urgent than the result on screen.
    note: str | None = None


class Unclear(Strict):
    """A condition typed in the person's own words that may be one from the list."""

    text: str
    id: str
    label: str


class Profile(Strict):
    name: str
    answers: Answers
    points: list[Point]
    topics: list[Topic]
    unclear: list[Unclear]
    tracking: Tracking
    reports: list[Report]
    step: int
    done: bool
    revision: int


class SaveRequest(Strict):
    answers: Answers
    step: int = Field(ge=0, lt=STEPS)
    done: bool
    revision: int


class RelatedRequest(Strict):
    region_id: Annotated[str, Field(max_length=60)]
    sensations: list[Sensation] = Field([], max_length=10)
    associated: list[Annotated[str, Field(max_length=60)]] = Field([], max_length=60)


class RelatedResponse(Strict):
    topics: list[Topic]


def _not_later(day: date | None) -> None:
    if day and not date.today() - timedelta(days=120 * 366) <= day <= date.today():
        raise ValueError("a date is in the future or too long ago")


class CheckRequest(Strict):
    entry: AnalyzeRequest
    # A check from the same sitting that this one corrects.
    replaces: Annotated[str, Field(max_length=40)] | None = None


class CheckStatus(Strict):
    still: bool = False
    gone: date | None = None

    @model_validator(mode="after")
    def one(self) -> CheckStatus:
        _not_later(self.gone)
        if self.still and self.gone:
            raise ValueError("a symptom cannot be there and gone")
        return self


class ReadingRequest(Strict):
    kind: Annotated[str, Field(max_length=20)]
    value: float = Field(allow_inf_nan=False)
    lower: float | None = Field(None, allow_inf_nan=False)
    at: NaiveDatetime

    @model_validator(mode="after")
    def plausible(self) -> ReadingRequest:
        kind = next((m for m in load_catalog().measurements if m.id == self.kind), None)
        if kind is None:
            raise ValueError("unknown measurement")
        if (kind.lower is None) != (self.lower is None):
            raise ValueError("only blood pressure has two numbers")
        if not kind.min <= self.value <= kind.max:
            raise ValueError("out of range")
        if kind.lower and not (kind.lower.min <= self.lower <= kind.lower.max and self.lower < self.value):
            raise ValueError("out of range")
        _not_later(self.at.date())
        if self.at > datetime.now() + timedelta(minutes=5):
            raise ValueError("a reading cannot be in the future")
        return self


class CourseRequest(Strict):
    name: Text
    doses: list[Dose] = Field(min_length=1, max_length=100)
    stopped: date | None = None
    end: date | None = None

    @model_validator(mode="after")
    def in_order(self) -> CourseRequest:
        for day in (self.stopped, self.end, *(d for dose in self.doses for d in (dose.start, dose.noted))):
            _not_later(day)
        if self.end and not self.stopped:
            raise ValueError("an end date needs a stopped medicine")
        known = [d for d in (*(dose.start for dose in self.doses), self.end) if d]
        if known != sorted(known):
            raise ValueError("the dates are not in order")
        return self


class LoginRequest(Strict):
    name: Name
    password: Annotated[SecretStr, Field(max_length=200)]


class CreateRequest(Strict):
    name: Name
    password: Password
    adult: Literal[True]


class RecoverRequest(Strict):
    name: Name
    code: Annotated[SecretStr, Field(max_length=80)]
    password: Password


class PasswordRequest(Strict):
    password: Annotated[SecretStr, Field(max_length=200)]


class Opened(Strict):
    token: str
    profile: Profile
    # Only right after a profile is made or recovered. It is never stored readable.
    recovery_code: str | None = None


class CodeResponse(Strict):
    recovery_code: str


class StatusResponse(Strict):
    any: bool
    catalog: Catalog


LABELS: dict[str, dict[str, str]] = {
    "sex": {"female": "Female", "male": "Male", "intersex": "Intersex"},
    "pregnant": {"yes": "Could be pregnant", "no": "Not pregnant", "unsure": "Not sure if pregnant"},
    "blood_thinner": {
        "yes": "Takes a blood thinner",
        "no": "Takes no blood thinner",
        "unsure": "Not sure about a blood thinner",
    },
    "smoking": {"no": "Does not smoke", "past": "Used to smoke", "yes": "Smokes"},
    "alcohol": {"none": "No alcohol in a usual week", "some": "Alcohol on some days", "most": "Alcohol on most days"},
    "active_days": {
        "0": "Active for 30 minutes on no days a week",
        "1-2": "Active for 30 minutes on 1–2 days a week",
        "3-4": "Active for 30 minutes on 3–4 days a week",
        "5-7": "Active for 30 minutes on 5–7 days a week",
    },
    "sleep": {"under_6": "Sleeps under 6 hours", "6_to_8": "Sleeps 6–8 hours", "over_8": "Sleeps over 8 hours"},
}


def _facts(a: Answers):
    """(id, label, group, body) for every answer that was given."""
    catalog = load_catalog()
    if a.birth_year:
        yield "birth_year", f"Born in {a.birth_year}", "about", None
    for field in ("sex", "pregnant"):
        if value := getattr(a, field):
            yield field, LABELS[field][value], "about", None
    if a.height_cm:
        yield "height_cm", f"{a.height_cm:g} cm tall", "about", None
    if a.weight_kg:
        yield "weight_kg", f"Weighs {a.weight_kg:g} kg", "about", None

    for c in catalog.conditions:
        if c.id in a.conditions:
            yield f"conditions:{c.id}", c.label, "conditions", c.body
    for text in dict.fromkeys(a.other_conditions):
        yield f"other_conditions:{text}", text, "conditions", None
    if a.no_conditions:
        yield "no_conditions", "None of the listed conditions", "conditions", None
    for f in catalog.family:
        if f.id in a.family:
            yield f"family:{f.id}", f.label, "family", None
    if a.no_family:
        yield "no_family", "None of the listed conditions in the family", "family", None

    for text in dict.fromkeys(", ".join(filter(None, (m.name, m.dose))) for m in a.medicines):
        yield f"medicines:{text}", text, "medicines", None
    if a.no_medicines:
        yield "no_medicines", "Takes no medicines", "medicines", None
    if a.blood_thinner:
        yield "blood_thinner", LABELS["blood_thinner"][a.blood_thinner], "medicines", None
    for text in dict.fromkeys(a.allergies):
        yield f"allergies:{text}", text, "allergies", None
    if a.no_allergies:
        yield "no_allergies", "No known allergies", "allergies", None

    for field in ("smoking", "alcohol", "active_days", "sleep"):
        if value := getattr(a, field):
            yield field, LABELS[field][value], "lifestyle", None


def points_of(contents: Contents) -> list[Point]:
    return [
        Point(id=i, label=label, group=group, body=body, since=contents.since[f"{i}={label}"])
        for i, label, group, body in _facts(contents.answers)
    ]


def dated(answers: Answers, before: dict[str, date]) -> dict[str, date]:
    """An answer keeps its date until it changes."""
    return {(key := f"{i}={label}"): before.get(key, date.today()) for i, label, _, _ in _facts(answers)}
