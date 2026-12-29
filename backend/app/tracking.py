"""What a person keeps over time: symptom checks, readings and medicines.

Every function takes the contents of a profile and returns new contents. Nothing here
judges a reading, and nothing here changes an urgency level.
"""

from __future__ import annotations

import secrets
from datetime import date, datetime

from .engine import analyze, find_region, load_graph
from .profile_models import (
    Answers,
    Check,
    CheckRequest,
    CheckStatus,
    Contents,
    Course,
    CourseRequest,
    Dose,
    Medicine,
    Reading,
    ReadingRequest,
    Tracking,
    dated,
)

# Far more than a person enters, and small enough to open quickly.
LIMITS = {"checks": 2000, "readings": 10_000, "medicines": 500}


class TrackingError(Exception):
    """`code` is a fixed word for the page."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def new_id() -> str:
    return secrets.token_hex(8)


def _with(contents: Contents, kind: str, items: list) -> Contents:
    if len(items) > LIMITS[kind]:
        raise TrackingError("full")
    return contents.model_copy(update={"tracking": contents.tracking.model_copy(update={kind: items})})


def _find(items: list, item_id: str):
    found = next((i for i in items if i.id == item_id), None)
    if found is None:
        raise TrackingError("gone")
    return found


def _swap(items: list, new) -> list:
    return [new if i.id == new.id else i for i in items]


# --- symptom checks ---------------------------------------------------------------


def add_check(contents: Contents, request: CheckRequest) -> Contents:
    """The rules run again here, so the saved result never depends on the page."""
    graph, entry = load_graph(), request.entry
    result = analyze(graph, entry)
    level = result.triage.level
    if not result.has_input or (result.may_rise and level in ("routine", "soon")):
        raise TrackingError("unfinished")
    now = datetime.now().replace(second=0, microsecond=0)
    checks = contents.tracking.checks
    old = next((c for c in checks if c.id == request.replaces), None)
    if old and old.region_id == entry.region_id and old.at.date() == now.date():
        checks = [c for c in checks if c is not old]
    check = Check(
        id=new_id(),
        at=now,
        region_id=entry.region_id,
        side=entry.side if find_region(graph, entry.region_id).paired else None,
        sensations=entry.sensations,
        associated=entry.associated,
        onset=entry.onset,
        duration=entry.duration,
        level=level,
    )
    return _with(contents, "checks", [*checks, check])


def set_check(contents: Contents, check_id: str, status: CheckStatus) -> Contents:
    checks = contents.tracking.checks
    check = _find(checks, check_id)
    if status.gone and status.gone < check.at.date():
        raise TrackingError("dates")
    new = check.model_copy(update={"still": date.today() if status.still else None, "gone": status.gone})
    return _with(contents, "checks", _swap(checks, new))


# --- readings ---------------------------------------------------------------------


def add_reading(contents: Contents, request: ReadingRequest) -> Contents:
    reading = Reading(id=new_id(), **request.model_dump())
    # Kept in order of time, whatever order they were typed in.
    items = sorted([*contents.tracking.readings, reading], key=lambda r: r.at)
    return _with(contents, "readings", items)


# --- medicines --------------------------------------------------------------------
# The list in the answers and the history describe the same medicines. The answers hold
# what is taken now, so a change to either one is carried over to the other.


def _now(course: Course) -> tuple[str, str]:
    return course.name, course.doses[-1].dose


def _answers_from(contents: Contents) -> Contents:
    """After a change to the history: bring the list in the answers up to date."""
    current = [Medicine(name=n, dose=d) for n, d in map(_now, _taken(contents.tracking.medicines))]
    # An empty list is "not answered". Stopping one medicine does not say "I take none".
    none = contents.answers.no_medicines and not current
    answers = Answers.model_validate(
        {**contents.answers.model_dump(), "medicines": [m.model_dump() for m in current], "no_medicines": none}
    )
    return contents.model_copy(
        update={
            "answers": answers,
            "since": dated(answers, contents.since),
            # An answer changed, so another window must not save its older list over it.
            "revision": contents.revision + 1,
        }
    )


def _taken(courses: list[Course]) -> list[Course]:
    return [c for c in courses if not c.stopped]


def follow_answers(answers: Answers, tracking: Tracking) -> Tracking:
    """After a change to the answers: bring the history up to date, without guessing a date."""
    today = date.today()
    wanted = [(m.name, m.dose) for m in answers.medicines]
    unmatched, kept = [], {}
    for course in _taken(tracking.medicines):
        if _now(course) in wanted:
            wanted.remove(_now(course))
        else:
            unmatched.append(course)
    for course in unmatched:
        same = next((w for w in wanted if w[0] == course.name), None)
        fresh = len(course.doses) == 1 and course.doses[0].noted == today and not course.doses[0].start
        if same and not fresh:
            wanted.remove(same)
            kept[course.id] = course.model_copy(update={"doses": [*course.doses, Dose(dose=same[1], noted=today)]})
        elif fresh:
            kept[course.id] = None  # Typed and corrected on the same day: it never was a medicine.
        else:
            kept[course.id] = course.model_copy(update={"stopped": today})
    courses = [new for c in tracking.medicines if (new := kept.get(c.id, c))]
    courses += [Course(id=new_id(), name=n, doses=[Dose(dose=d, noted=today)]) for n, d in wanted]
    return tracking if courses == tracking.medicines else tracking.model_copy(update={"medicines": courses})


def add_medicine(contents: Contents, request: CourseRequest) -> Contents:
    course = Course(id=new_id(), **request.model_dump())
    if not course.stopped and _now(course) in map(_now, _taken(contents.tracking.medicines)):
        raise TrackingError("twice")
    return _answers_from(_with(contents, "medicines", [*contents.tracking.medicines, course]))


def set_medicine(contents: Contents, course_id: str, request: CourseRequest) -> Contents:
    courses = contents.tracking.medicines
    course = Course(id=_find(courses, course_id).id, **request.model_dump())
    if not course.stopped and _now(course) in [_now(c) for c in _taken(courses) if c.id != course_id]:
        raise TrackingError("twice")
    return _answers_from(_with(contents, "medicines", _swap(courses, course)))


# --- removing ---------------------------------------------------------------------


def remove(contents: Contents, kind: str, item_id: str) -> Contents:
    items = getattr(contents.tracking, kind)
    found = _find(items, item_id)
    contents = _with(contents, kind, [i for i in items if i is not found])
    return _answers_from(contents) if kind == "medicines" else contents
