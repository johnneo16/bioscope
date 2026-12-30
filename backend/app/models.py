"""Pydantic models: the shape of anatomy_graph.json and of the HTTP API."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Vec3 = tuple[float, float, float]
DepthLayer = Literal["skin", "msk", "visceral", "neural"]
Sensation = Literal["sharp", "dull", "radiating", "numbness", "tightness"]
Onset = Literal["sudden", "gradual"]
Side = Literal["left", "right", "both"]
Duration = Literal["minutes", "hours", "days", "weeks", "months"]
TriageLevel = Literal["routine", "soon", "urgent", "emergency"]
Fit = Literal["unscored", "strong", "partial", "weak"]

SENSATION_LABELS: dict[str, str] = {
    "sharp": "sharp or stabbing pain",
    "dull": "dull or aching pain",
    "radiating": "pain that spreads",
    "numbness": "numbness or tingling",
    "tightness": "a tight or heavy feeling",
}
ONSET_LABELS: dict[str, str] = {"sudden": "a sudden start", "gradual": "a slow start"}
DURATION_LABELS: dict[str, str] = {
    "minutes": "under an hour",
    "hours": "a few hours",
    "days": "a few days",
    "weeks": "a few weeks",
    "months": "three months or more",
}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --------------------------------------------------------------------------
# Graph file
# --------------------------------------------------------------------------


class Pathway(Strict):
    id: str
    zone: str
    via: str
    # Control points in body space, metres. +x patient left, +y up, +z anterior.
    points: list[Vec3] = Field(min_length=2)


class Features(Strict):
    """Observations that support a possibility. `key` ones are named when missing."""

    sensations: list[Sensation] = []
    associated: list[str] = []
    onset: list[Onset] = []
    duration: list[Duration] = []
    key: list[str] = []


class DifferentialNode(Strict):
    id: str
    name: str
    system: str
    serious: bool = False
    summary: str
    features: Features


class RuleCondition(Strict):
    """All populated fields must hold. `any_*` needs one hit, `all_*` needs all."""

    # "any" is for signs that are an emergency wherever they are entered.
    regions: Annotated[list[str], Field(min_length=1)] | Literal["any"]
    all_sensations: list[Sensation] = []
    any_sensations: list[Sensation] = []
    all_associated: list[str] = []
    any_associated: list[str] = []
    onset: list[Onset] = []
    duration: list[Duration] = []
    sides: list[Side] = []


class RedFlagRule(Strict):
    id: str
    level: Literal["soon", "urgent", "emergency"]
    title: str
    guidance: str
    question: str
    source: str
    when: RuleCondition


class Referral(Strict):
    baseline: Literal["routine", "soon"]
    first_contact: str
    specialties: list[str]


class RegionNode(Strict):
    id: str
    name: str
    subtitle: str
    area: str
    # Exists on both sides. Anchor and pathways describe one; the page mirrors them.
    paired: bool = False
    depth_layer: DepthLayer
    anchor: Vec3
    view: Literal["anterior", "posterior", "left"]
    innervated_by: list[str]
    pathways: list[Pathway]
    associated: list[str]
    referral: Referral
    questions: list[str] = Field(min_length=3)
    differentials: list[DifferentialNode]


class EmergencyNumber(Strict):
    region: str
    number: str


class Source(Strict):
    title: str
    url: str


class Area(Strict):
    id: str
    name: str


class AnatomyGraph(Strict):
    version: str
    emergency_numbers: list[EmergencyNumber] = Field(min_length=1)
    associated_symptoms: dict[str, str]
    # Offered in every region. Each one alone is an emergency.
    anywhere: list[str]
    areas: list[Area]
    sources: dict[str, Source]
    regions: list[RegionNode]
    red_flags: list[RedFlagRule]


# --------------------------------------------------------------------------
# HTTP API
# --------------------------------------------------------------------------


class AssociatedOption(BaseModel):
    id: str
    label: str


class AnywhereSign(AssociatedOption):
    guidance: str


class RegionRedFlag(BaseModel):
    id: str
    level: TriageLevel
    title: str


class RegionOut(BaseModel):
    id: str
    name: str
    subtitle: str
    area: str
    paired: bool
    depth_layer: DepthLayer
    anchor: Vec3
    view: str
    innervated_by: list[str]
    referred_zones: list[str]
    pathways: list[Pathway]
    associated: list[AssociatedOption]
    red_flags: list[RegionRedFlag]


class RegionsResponse(BaseModel):
    version: str
    emergency_numbers: list[EmergencyNumber]
    associated_symptoms: dict[str, str]
    anywhere: list[AnywhereSign]
    areas: list[Area]
    regions: list[RegionOut]
    # The server can read text with AI. The person must still agree first.
    ai_reading: bool = False
    # Text is read by a model on this computer, so there is nothing to agree to.
    device_reading: bool = False


class Suggestion(Strict):
    """Things the person may have meant. Never applied until they confirm."""

    region_id: str | None = None
    sensations: list[Sensation] = Field(default=[], max_length=5)
    associated: list[str] = Field(default=[], max_length=60)
    onset: Onset | None = None
    duration: Duration | None = None
    side: Side | None = None


class AnalyzeRequest(Strict):
    region_id: str
    sensations: list[Sensation] = Field(default=[], max_length=5)
    associated: list[str] = Field(default=[], max_length=60)
    onset: Onset | None = None
    duration: Duration | None = None
    # Only for regions that exist on both sides.
    side: Side | None = None
    # Not part of the result. Only used to tell whether an answer could raise it.
    unconfirmed: Suggestion | None = None


class DifferentialOut(BaseModel):
    id: str
    name: str
    serious: bool
    summary: str
    fit: Fit
    matches: list[str]
    missing: list[str]
    reasoning: str


class DifferentialGroup(BaseModel):
    system: str
    items: list[DifferentialOut]


class TriggeredFlag(BaseModel):
    id: str
    level: TriageLevel
    title: str
    guidance: str
    source: Source


class Triage(BaseModel):
    level: TriageLevel
    headline: str
    action: str
    first_contact: str
    specialties: list[str]


class AnalyzeResponse(BaseModel):
    region_id: str
    has_input: bool
    triage: Triage
    # Confirming something in `unconfirmed` could make this more urgent.
    may_rise: bool = False
    red_flags: list[TriggeredFlag]
    differentials: list[DifferentialGroup]
    questions: list[str]
    disclaimer: str


class ParseRequest(Strict):
    text: str = Field(min_length=1, max_length=2000)
    # True only after the person agreed to send this text to the AI service.
    use_ai: bool = False
    # The person does not want to wait for a model: listed words only.
    quick: bool = False


class ParseResponse(BaseModel):
    engine: str
    region_id: str | None
    sensations: list[Sensation]
    associated: list[str]
    onset: Onset | None
    duration: Duration | None
    side: Side | None = None
    # A body area was named, but no place in it: "my leg is swollen".
    area: str | None = None
    negated: list[str]
    suggested: Suggestion = Suggestion()
    # Part of the text fits no tag, so the result does not cover all of it.
    incomplete: bool = False
    not_covered: list[str] = []
    # Tag -> the person's own words it was read from, where a model pointed at them.
    quotes: dict[str, str] = {}
    # AI was asked for but did not answer, so this is the keyword result.
    ai_unavailable: bool = False
