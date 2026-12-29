"""Deterministic triage engine.

There is no scoring model here on purpose. Every line shown to the user can be
traced to one rule or one feature list in anatomy_graph.json.
"""

from __future__ import annotations

import json
from functools import lru_cache
from itertools import product
from pathlib import Path

from .models import (
    DURATION_LABELS,
    ONSET_LABELS,
    SENSATION_LABELS,
    AnalyzeRequest,
    AnalyzeResponse,
    AnatomyGraph,
    AnywhereSign,
    AssociatedOption,
    DifferentialGroup,
    DifferentialNode,
    DifferentialOut,
    RedFlagRule,
    RegionNode,
    RegionOut,
    RegionRedFlag,
    RegionsResponse,
    RuleCondition,
    Triage,
    TriggeredFlag,
)

GRAPH_PATH = Path(__file__).parent / "data" / "anatomy_graph.json"
DISCLAIMER = "Educational & pre-visit preparation scope — not a medical diagnosis."

LEVEL_RANK = {"routine": 0, "soon": 1, "urgent": 2, "emergency": 3}
FIT_RANK = {"strong": 0, "partial": 1, "unscored": 2, "weak": 3}

TRIAGE_COPY = {
    "routine": (
        "No red-flag rule matched",
        "Book a routine appointment if it persists or worries you. "
        "A clear result here does not rule out a serious cause.",
    ),
    "soon": (
        "Get this checked soon",
        "Book an appointment within the next few days. "
        "If it gets worse or new symptoms appear, seek care sooner.",
    ),
    "urgent": (
        "Seek medical care today",
        "Contact a doctor or urgent care service today. "
        "If it worsens suddenly, treat it as an emergency.",
    ),
    "emergency": (
        "Get emergency help now",
        "If this is happening now, call emergency services. Do not drive yourself, "
        "and do not wait for an appointment.",
    ),
}


class UnknownRegionError(KeyError):
    pass


class UnknownSymptomError(ValueError):
    pass


def validate_references(graph: AnatomyGraph) -> None:
    """Fail at startup if the JSON points at something that does not exist."""
    region_ids = [r.id for r in graph.regions]
    if len(region_ids) != len(set(region_ids)):
        raise ValueError("Duplicate region id in anatomy graph")
    symptoms = set(graph.associated_symptoms)

    def check(ids: list[str], allowed: set[str], where: str) -> None:
        unknown = set(ids) - allowed
        if unknown:
            raise ValueError(f"{where}: unknown reference {sorted(unknown)}")

    area_ids = {a.id for a in graph.areas}
    check(graph.anywhere, symptoms, "anywhere")
    for sign in graph.anywhere:
        # The page treats these as an emergency before a region is known.
        if not any(
            r.level == "emergency"
            and r.when == RuleCondition(regions="any", all_associated=[sign])
            for r in graph.red_flags
        ):
            raise ValueError(f"anywhere/{sign}: no emergency rule of its own")

    offered = {r.id: {*r.associated, *graph.anywhere} for r in graph.regions}
    for region in graph.regions:
        check([region.area], area_ids, region.id)
        check(region.associated, symptoms, region.id)
        for diff in region.differentials:
            f = diff.features
            check(f.associated, offered[region.id], f"{region.id}/{diff.id}")
            known = {*f.sensations, *f.associated, *f.onset, *f.duration}
            check(f.key, known, f"{region.id}/{diff.id} key")

    for rule in graph.red_flags:
        check([rule.source], set(graph.sources), rule.id)
        where = region_ids if rule.when.regions == "any" else rule.when.regions
        check(where, set(region_ids), rule.id)
        if rule.when.sides:
            check(where, {r.id for r in graph.regions if r.paired}, f"{rule.id} sides")
        for region_id in where:
            # A rule nobody can trigger from the UI is a silent safety gap.
            check(rule.when.all_associated, offered[region_id], f"{rule.id}@{region_id}")
            any_of = set(rule.when.any_associated)
            if any_of and not any_of & offered[region_id]:
                raise ValueError(f"{rule.id}@{region_id}: no reachable symptom")
            check(rule.when.any_associated, symptoms, rule.id)


@lru_cache(maxsize=1)
def load_graph() -> AnatomyGraph:
    graph = AnatomyGraph.model_validate(json.loads(GRAPH_PATH.read_text(encoding="utf-8")))
    validate_references(graph)
    return graph


def find_region(graph: AnatomyGraph, region_id: str) -> RegionNode:
    for region in graph.regions:
        if region.id == region_id:
            return region
    raise UnknownRegionError(region_id)


def list_regions(graph: AnatomyGraph) -> RegionsResponse:
    return RegionsResponse(
        version=graph.version,
        emergency_numbers=graph.emergency_numbers,
        associated_symptoms=graph.associated_symptoms,
        anywhere=[
            AnywhereSign(
                id=a,
                label=graph.associated_symptoms[a],
                guidance=next(
                    r.guidance
                    for r in graph.red_flags
                    if r.when.regions == "any" and r.when.all_associated == [a]
                ),
            )
            for a in graph.anywhere
        ],
        areas=graph.areas,
        regions=[
            RegionOut(
                **region.model_dump(
                    include={
                        "id", "name", "subtitle", "area", "paired", "depth_layer", "anchor",
                        "view", "innervated_by", "pathways",
                    }
                ),
                referred_zones=list(dict.fromkeys(p.zone for p in region.pathways)),
                associated=[
                    AssociatedOption(id=a, label=graph.associated_symptoms[a])
                    for a in region.associated
                ],
                red_flags=[
                    RegionRedFlag(id=r.id, level=r.level, title=r.title)
                    for r in graph.red_flags
                    if applies_in(r, region.id)
                ],
            )
            for region in graph.regions
        ],
    )


def applies_in(rule: RedFlagRule, region_id: str) -> bool:
    return rule.when.regions == "any" or region_id in rule.when.regions


def rule_matches(rule: RedFlagRule, req: AnalyzeRequest) -> bool:
    w = rule.when
    sensations, associated = set(req.sensations), set(req.associated)
    return (
        applies_in(rule, req.region_id)
        and set(w.all_sensations) <= sensations
        and (not w.any_sensations or bool(sensations & set(w.any_sensations)))
        and set(w.all_associated) <= associated
        and (not w.any_associated or bool(associated & set(w.any_associated)))
        and (not w.onset or req.onset in w.onset)
        and (not w.duration or req.duration in w.duration)
        and (not w.sides or req.side in w.sides)
    )


def join_words(items: list[str], conjunction: str = "and") -> str:
    if len(items) < 2:
        return "".join(items)
    return f"{', '.join(items[:-1])} {conjunction} {items[-1]}"


def evaluate_differential(
    node: DifferentialNode, req: AnalyzeRequest, labels: dict[str, str]
) -> DifferentialOut:
    f = node.features
    present = {*req.sensations, *req.associated, req.onset, req.duration} - {None}
    expected = [*f.sensations, *f.associated, *f.onset, *f.duration]
    matched = [x for x in expected if x in present]
    missing = [x for x in f.key if x not in present]

    if not present:
        fit = "unscored"
        reasoning = f"Often described with {join_words([labels[k] for k in f.key])}."
    else:
        key_hits = len(f.key) - len(missing)
        if len(matched) >= 2 and key_hits * 2 >= len(f.key):
            fit = "strong"
        elif matched:
            fit = "partial"
        else:
            fit = "weak"
        parts = []
        if matched:
            parts.append(f"Matches {join_words([labels[m] for m in matched])}.")
        if missing:
            parts.append(f"Less likely without {join_words([labels[m] for m in missing], 'or')}.")
        if node.serious:
            parts.append("Symptoms alone cannot rule it out.")
        reasoning = " ".join(parts)

    return DifferentialOut(
        id=node.id,
        name=node.name,
        serious=node.serious,
        summary=node.summary,
        fit=fit,
        matches=[labels[m] for m in matched],
        missing=[labels[m] for m in missing],
        reasoning=reasoning,
    )


def triage(graph: AnatomyGraph, req: AnalyzeRequest) -> tuple[list[RedFlagRule], str]:
    """The rules that match, most urgent first, and the resulting level."""
    triggered = sorted(
        (r for r in graph.red_flags if rule_matches(r, req)),
        key=lambda r: -LEVEL_RANK[r.level],
    )
    baseline = find_region(graph, req.region_id).referral.baseline
    level = max([baseline, *(r.level for r in triggered)], key=LEVEL_RANK.__getitem__)
    return triggered, level


def may_rise(graph: AnatomyGraph, req: AnalyzeRequest, level: str) -> bool:
    """Could confirming the unconfirmed parts give a more urgent level?

    Adding a symptom never lowers the level, so all of them together is the worst
    case. Region, onset, duration and side replace each other, so each mix is tried.
    """
    maybe = req.unconfirmed
    if maybe is None:
        return False
    return any(
        LEVEL_RANK[
            triage(
                graph,
                AnalyzeRequest(
                    region_id=region,
                    sensations=list({*req.sensations, *maybe.sensations}),
                    associated=list({*req.associated, *maybe.associated}),
                    onset=onset,
                    duration=duration,
                    side=side,
                ),
            )[1]
        ]
        > LEVEL_RANK[level]
        for region, onset, duration, side in product(
            {req.region_id, maybe.region_id or req.region_id},
            {req.onset, maybe.onset or req.onset},
            {req.duration, maybe.duration or req.duration},
            {req.side, maybe.side or req.side},
        )
    )


def analyze(graph: AnatomyGraph, req: AnalyzeRequest) -> AnalyzeResponse:
    region = find_region(graph, req.region_id)
    maybe = req.unconfirmed.associated if req.unconfirmed else []
    unknown = {*req.associated, *maybe} - set(graph.associated_symptoms)
    if unknown:
        raise UnknownSymptomError(f"Unknown associated symptom: {', '.join(sorted(unknown))}")

    has_input = bool(req.sensations or req.associated or req.onset or req.duration)
    triggered, level = triage(graph, req)
    headline, action = TRIAGE_COPY[level]
    if level == "soon" and not triggered:
        headline = "Worth a check-up, even without a red flag"

    labels = {
        **SENSATION_LABELS,
        **ONSET_LABELS,
        **DURATION_LABELS,
        **{k: v[0].lower() + v[1:] for k, v in graph.associated_symptoms.items()},
    }
    groups: dict[str, list[DifferentialOut]] = {}
    for node in region.differentials:
        groups.setdefault(node.system, []).append(evaluate_differential(node, req, labels))
    for items in groups.values():
        items.sort(key=lambda d: (FIT_RANK[d.fit], not d.serious))
    ordered = sorted(
        groups.items(), key=lambda kv: min((FIT_RANK[d.fit], not d.serious) for d in kv[1])
    )

    # Flag-specific questions come first, then the region's own; always three.
    questions = list(dict.fromkeys([*(r.question for r in triggered[:2]), *region.questions]))[:3]

    return AnalyzeResponse(
        region_id=region.id,
        has_input=has_input,
        may_rise=may_rise(graph, req, level),
        triage=Triage(
            level=level,
            headline=headline,
            action=action,
            first_contact=(
                "Emergency department" if level == "emergency" else region.referral.first_contact
            ),
            specialties=region.referral.specialties,
        ),
        red_flags=[
            TriggeredFlag(
                id=r.id,
                level=r.level,
                title=r.title,
                guidance=r.guidance,
                source=graph.sources[r.source],
            )
            for r in triggered
        ],
        differentials=[DifferentialGroup(system=s, items=i) for s, i in ordered],
        questions=questions,
        disclaimer=DISCLAIMER,
    )
