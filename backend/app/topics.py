"""Topics worth raising with a doctor, found by vector search and decided by fixed rules.

The search only proposes topics that share words with the person's answers. A topic is
returned only when its rule in `topics.json` is met by answers that were given, so an
open question never counts as "no" or "yes". Nothing here sets or lowers an urgency level.
"""

from __future__ import annotations

import json
from datetime import date
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator

from .engine import load_graph
from .models import Strict
from .profile_models import Answers, Source, Topic, Unclear, load_catalog
from .vector_store import VectorStore, words_of

TOPICS_PATH = Path(__file__).parent / "data" / "topics.json"
SENSATIONS = {"sharp", "dull", "radiating", "numbness", "tightness"}
ANSWERS = ("blood_thinner", "pregnant", "smoking", "alcohol", "active_days", "sleep")
AGES = {"age:40_to_74": (40, 74), "age:65_plus": (65, 200)}
SAME_WORD = 0.82


class ReadSource(Source):
    read: date
    says: str


class Symptoms(Strict):
    """Every part that is given must fit."""

    regions: list[str] | None = None
    any: list[str] | None = None


class TopicRule(Strict):
    id: str
    title: str
    ask: str
    see: str
    source: ReadSource
    when: list[list[str]] = Field(min_length=1)
    unless: list[str] = []
    symptoms: Symptoms | None = None
    note: str | None = None


class TopicFile(Strict):
    about: str
    reasons: dict[str, str]
    topics: list[TopicRule]

    @model_validator(mode="after")
    def known(self) -> TopicFile:
        catalog, graph = load_catalog(), load_graph()
        possible = {"medicines", *AGES}
        possible |= {f"conditions:{c.id}" for c in catalog.conditions}
        possible |= {f"family:{c.id}" for c in catalog.family}
        for field in ANSWERS:
            options = str(Answers.model_fields[field].annotation)
            possible |= {f"{field}:{o}" for o in options.replace('"', "'").split("'")[1::2]}
        regions = {r.id for r in graph.regions}
        signs = SENSATIONS | set(graph.associated_symptoms)
        if len({t.id for t in self.topics}) != len(self.topics):
            raise ValueError("two topics share an id")
        for topic in self.topics:
            keys = {key for option in topic.when for key in option}
            if not all(topic.when) or keys - set(self.reasons):
                raise ValueError(f"{topic.id}: an answer without a reason to show")
            if (keys | set(topic.unless)) - possible:
                raise ValueError(f"{topic.id}: unknown answer")
            if s := topic.symptoms:
                if set(s.regions or []) - regions or set(s.any or []) - signs or not (s.regions or s.any):
                    raise ValueError(f"{topic.id}: unknown region or symptom")
        return self


@lru_cache
def load_topics() -> tuple[TopicFile, VectorStore]:
    file = TopicFile.model_validate(json.loads(TOPICS_PATH.read_text("utf-8")))
    graph = load_graph()
    regions = {r.id: r.name for r in graph.regions}
    store = VectorStore()
    store.fill(
        {
            "tag": topic.id,
            "rule": topic,
            "text": " ".join(
                [topic.title, topic.ask]
                + [file.reasons[key] for option in topic.when for key in option]
                + [regions[r] for r in (topic.symptoms and topic.symptoms.regions) or []]
                + [graph.associated_symptoms.get(s, s) for s in (topic.symptoms and topic.symptoms.any) or []]
            ),
        }
        for topic in file.topics
    )
    return file, store


@lru_cache
def _wordings() -> VectorStore:
    catalog = load_catalog()
    store = VectorStore()
    store.fill(
        [{"tag": c.id, "text": text} for c in catalog.conditions for text in (c.label, *c.also)]
        + [{"tag": "", "text": text} for text in catalog.different]
    )
    return store


def held(a: Answers) -> set[str]:
    """Every answer a rule can ask for. Open questions are simply absent."""
    keys = {f"conditions:{c}" for c in a.conditions} | {f"family:{c}" for c in a.family}
    keys |= {f"{field}:{value}" for field in ANSWERS if (value := getattr(a, field))}
    if a.medicines:
        keys.add("medicines")
    if a.birth_year:
        # Only the year is known, so both possible ages must fit.
        oldest = date.today().year - a.birth_year
        keys |= {key for key, (low, high) in AGES.items() if low <= oldest - 1 and oldest <= high}
    return keys


def _fits(symptoms: Symptoms, region_id: str, signs: set[str]) -> bool:
    return (symptoms.regions is None or region_id in symptoms.regions) and (
        symptoms.any is None or bool(signs & set(symptoms.any))
    )


def _sentence(reasons: list[str]) -> str:
    start = ", ".join(reasons[:-1])
    return f"Because {start} and {reasons[-1]}" if start else f"Because {reasons[-1]}"


def _find(a: Answers, extra: str, wanted) -> list[Topic]:
    file, store = load_topics()
    have = held(a)
    query = " ".join([file.reasons[k] for k in sorted(have) if k in file.reasons] + [extra])
    found = []
    for i in store.candidates(words_of(query), len(store.documents)):
        rule: TopicRule = store.documents[i]["rule"]
        met = [key for option in rule.when if have.issuperset(option) for key in option]
        if not met or have.intersection(rule.unless) or not wanted(rule.symptoms):
            continue
        found.append((file.topics.index(rule), rule, list(dict.fromkeys(met))))
    return [
        Topic(
            id=rule.id,
            title=rule.title,
            because=_sentence([file.reasons[key] for key in met]),
            points=[key if key.startswith(("conditions:", "family:")) else key.partition(":")[0] for key in met],
            ask=rule.ask,
            see=rule.see,
            source=Source(title=rule.source.title, url=rule.source.url),
            note=rule.note,
        )
        # The order of the file, so that the list does not jump when an answer changes.
        for _, rule, met in sorted(found, key=lambda f: f[0])
    ]


def topics_for(a: Answers) -> list[Topic]:
    return _find(a, "", lambda symptoms: symptoms is None)


def related(a: Answers, region_id: str, signs: list[str]) -> list[Topic]:
    names = load_graph().associated_symptoms
    words = " ".join(names.get(s, s) for s in signs)
    return _find(a, words, lambda s: s is not None and _fits(s, region_id, set(signs)))


def _same_words(typed: str, wording: str) -> bool:
    """Spelling mistakes pass, another word does not: "low blood pressure" is not "high"."""
    a, b = words_of(typed), words_of(wording)
    return len(a) == len(b) and all(SequenceMatcher(None, x, y).ratio() >= SAME_WORD for x, y in zip(a, b))


def unclear(a: Answers) -> list[Unclear]:
    """Typed conditions that look like one from the list. The person decides."""
    labels = {c.id: c.label for c in load_catalog().conditions}
    found = []
    for text in dict.fromkeys(a.other_conditions):
        best = _wordings().search(text, 1)
        if not best:
            continue
        tag, wording = best[0][1]["tag"], best[0][1]["text"]
        if tag and tag not in a.conditions and _same_words(text, wording):
            found.append(Unclear(text=text, id=tag, label=labels[tag]))
    return found
