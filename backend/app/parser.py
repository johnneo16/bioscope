"""Free text -> standard tags.

`KeywordParser` is the stand-in for an LLM. To plug one in, write a class with
the same `parse` signature, have the model return `ParseResponse` as structured
output, and return it from `get_parser`. Nothing else has to change, because the
triage rules only ever see validated tags and never the raw text.
"""

from __future__ import annotations

import re
from typing import Protocol

from .models import ParseResponse


class SymptomParser(Protocol):
    def parse(self, text: str) -> ParseResponse: ...


# The earliest mention wins, because people name where it starts before where it
# spreads. Ties go to the pattern listed first, so specific phrases sit on top.
REGION_PATTERNS: list[tuple[str, str]] = [
    ("left_shoulder", r"left shoulder|left arm|brachial"),
    ("cervical_spine", r"\bneck\b|cervical|nape"),
    ("chest_skin", r"skin (?:on|over|of) (?:my |the )?(?:chest|ribs)|(?:chest|rib) rash"),
    ("heart", r"\bheart\b"),
    ("lungs", r"\blungs?\b"),
    ("chest_wall", r"\bchest\b|sternum|breastbone|\bribs?\b"),
    ("liver", r"\bliver\b|gall ?bladder|right (?:upper )?(?:abdomen|belly|tummy)|under (?:my )?right ribs"),
    ("kidneys", r"\bkidneys?\b|\bflanks?\b|\bloins?\b"),
    ("stomach", r"\bstomach\b|\btummy\b|\bbelly\b|abdom\w+|epigastr\w+"),
]

SENSATION_PATTERNS: dict[str, str] = {
    "sharp": r"\bsharp|stabb\w+|knife|piercing|shooting",
    "dull": r"\bdull\b|\bach(?:e|es|ing|y)\b|\bsore\w*",
    "radiating": r"radiat\w+|spread\w*|shooting|(?:goes|going|moves|moving|travels?|travell?ing) (?:down|up|to|into|through)",
    "numbness": r"\bnumb\w*|tingl\w+|pins and needles",
    "tightness": r"\btight\w*|squeez\w+|(?<!blood )pressure|crushing|heav(?:y|iness)|constrict\w*",
}

ASSOCIATED_PATTERNS: dict[str, str] = {
    "breathless": r"breathless\w*|short(?:ness)? of breath|(?:can'?t|cannot|hard to|trouble|difficulty) breath\w*",
    "sweating": r"sweat\w*|clammy",
    "nausea": r"nause\w+|vomit\w*|throw\w* up|feel\w* sick",
    "lightheaded": r"light-?\s?headed\w*|dizz\w+|faint\w*",
    "palpitations": r"palpitat\w+|racing heart|heart (?:is )?(?:racing|pounding|fluttering)",
    "fever": r"fever\w*|chills|high temperature",
    "cough": r"\bcough\w*",
    "blood": r"\bblood(?:y|ied)?\b(?! (?:pressure|sugar|test|tests|group|thinner))",
    "jaundice": r"jaundice|yellow (?:skin|eyes)",
    "urinary": r"(?:burning|pain\w*) (?:when |on )?(?:pee\w*|urinat\w+)|pee\w* (?:more )?often",
    "weakness": r"\bweak\w*",
    "clumsy_gait": r"clums\w+|unsteady|dropping things|trouble walking",
    "bladder_bowel": r"incontinen\w+|(?:lost|loss of|losing) (?:bladder|bowel)(?: or bowel)? control|(?:can'?t|cannot) (?:pee|urinate)",
    "rash": r"\brash\b|blister\w*",
    "injury": r"\binjur\w+|\bfell\b|\baccident\b|\bcrash\b",
    "severe": r"\bsevere\w*|worst|excruciating|unbearable|agoni\w+",
    "after_eating": r"(?:after|when) (?:i )?(?:eat\w*|meals?|food)",
    "worse_breathing": r"(?:when|as) i breathe|deep breath|breathing in",
    "worse_movement": r"(?:when|as) i (?:move|turn|lift|press)|with movement",
    "severe_headache": r"(?:bad|severe|terrible|worst) headache",
    "weight_loss": r"weight loss|los(?:t|ing) weight",
}

ONSET_PATTERNS = {
    "sudden": r"sudden\w*|all at once|out of nowhere",
    "gradual": r"gradual\w*|slowly|over time|crept",
}
DURATION_PATTERNS = {
    "months": r"\bmonths?\b|\byears?\b",
    "weeks": r"\bweeks?\b",
    "days": r"\bdays?\b|yesterday",
    "hours": r"\bhours?\b|this morning|since last night",
    "minutes": r"\bminutes?\b|just now|just started",
}

# A negator counts only inside the same clause, at most three words before the hit.
# "and" ends a clause so that "doesn't go away and spreads" keeps "spreads".
NEGATION = re.compile(
    r"\b(?:no|not|without|never|denies|deny|isn'?t|doesn'?t|don'?t|didn'?t|haven'?t|hasn'?t)"
    r"(?:\s+[\w'-]+){0,3}\s*$"
)
CLAUSE_BREAK = re.compile(r"[.;,!?\n]|\band\b|\bbut\b|\bhowever\b|\balthough\b")


class KeywordParser:
    engine = "keyword-stub"

    @staticmethod
    def _state(text: str, pattern: str) -> str | None:
        """'present' if any mention is affirmed, 'negated' if all are, else None."""
        state = None
        for hit in re.finditer(pattern, text):
            clause = CLAUSE_BREAK.split(text[: hit.start()])[-1]
            if not NEGATION.search(clause):
                return "present"
            state = "negated"
        return state

    @staticmethod
    def _first_region(text: str) -> str | None:
        hits = []
        for order, (region_id, pattern) in enumerate(REGION_PATTERNS):
            for hit in re.finditer(pattern, text):
                clause = CLAUSE_BREAK.split(text[: hit.start()])[-1]
                if not NEGATION.search(clause):
                    hits.append((hit.start(), order, region_id))
                    break
        return min(hits)[2] if hits else None

    def parse(self, text: str) -> ParseResponse:
        lowered = text.lower().replace("\u2019", "'")
        negated: list[str] = []

        def collect(patterns: dict[str, str]) -> list[str]:
            present = []
            for tag, pattern in patterns.items():
                state = self._state(lowered, pattern)
                if state == "present":
                    present.append(tag)
                elif state == "negated":
                    negated.append(tag)
            return present

        def first(patterns: dict[str, str]) -> str | None:
            return next((k for k, p in patterns.items() if self._state(lowered, p) == "present"), None)

        return ParseResponse(
            engine=self.engine,
            region_id=self._first_region(lowered),
            sensations=collect(SENSATION_PATTERNS),
            associated=collect(ASSOCIATED_PATTERNS),
            onset=first(ONSET_PATTERNS),
            duration=first(DURATION_PATTERNS),
            negated=negated,
        )


def get_parser() -> SymptomParser:
    """FastAPI dependency: swap the return value to plug in an LLM parser."""
    return KeywordParser()
