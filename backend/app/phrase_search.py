"""Free text -> "did you mean" suggestions, by vector search over listed wordings.

It runs on this machine and costs nothing. A match is never applied: it only
joins `suggested`, and the person confirms it. The keywords' own result is not
changed, so a search can add a question but never remove a symptom.

    python -m app.phrase_search build                 write the database file
    python -m app.phrase_search search "sans phool"   show the nearest wordings

Privacy: never log or store the text that was searched for.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
import re
import sys
from difflib import SequenceMatcher
from functools import lru_cache
from itertools import combinations
from pathlib import Path
from typing import Any, Iterator

from . import vector_store
from .engine import load_graph
from .models import DURATION_LABELS, ONSET_LABELS, SENSATION_LABELS, ParseResponse, Suggestion
from .parser import CHEST, CLAUSE_BREAK, LEG_TAGS, LEG_WORD, NEGATION
from .vector_store import VectorStore, words_of

log = logging.getLogger("bioscope.search")

PHRASES = Path(__file__).parent / "data" / "phrases.json"
DATABASE = Path(__file__).parent / "data" / "phrases.db.jsonl"

# Chosen on evals/sentences.json; evals/holdout.json is only for checking.
CLOSE = 0.5
BEATEN_BY = 0.08  # A match gives way to one on the same words that is this much closer.
ONE_WORD = 0.8  # Letters in common for a single misspelled word.
CANDIDATES = 600
CHUNK, OVERLAP = 14, 6

# Words that say nothing by themselves. "my neck" must not match "hit my neck".
FILLER = set("""
a an the my your his her me i i'm im i've it its it's this that there of in on at to by for from with into and or as
if is am are was were be been being has have had having do does did go goes going gone went get gets getting got
feel feels feeling felt look looks looking just keep keeps really very so too all some any out up when while after
across behind mein me main pe par ka ki ke ko se hai hain ho hota hoti raha rahi rahe rha gaya gayi gaye gya hoon hun tha aa
left right side both one
""".split())
BODY = set("""
neck head shoulder arm arms hand hands leg legs foot feet knee knees hip ankle calf shin thigh toes toe back stomach
skin body bone sir sar pair tang taang haath ghutna ghutne pindli takhna takhne kulhe
""".split())
PAIN = set("pain pane ache aches hurt hurts dard takleef jalan sujan akdan marod swollen racing churning".split())
HINDI_NOT = {"nahi", "nahin", "nhi", "nahi'n", "mat", "bina"}
AND = re.compile(CLAUSE_BREAK.pattern + r"|\baur\b|\bpar\b(?= \w+ nah)|\blekin\b|\bmagar\b")


def expand(phrase: str, rng: random.Random) -> list[str]:
    """Combinations of a phrase's slots in which every pair of choices meets at least once.

    All combinations together would be millions, and add nothing to the search.
    """
    slots = [
        [c.replace("_", " ") for c in slot.rstrip("?").split("|")] + ([""] if slot.endswith("?") else [])
        for slot in phrase.split()
    ]
    if len(slots) == 1:
        return slots[0]
    missing = {
        (a, x, b, y): None
        for a, b in combinations(range(len(slots)), 2)
        for x in range(len(slots[a]))
        for y in range(len(slots[b]))
    }
    made: dict[str, None] = {}
    while missing:
        a, x, b, y = next(iter(missing))
        pick = {a: x, b: y}
        for i in rng.sample(range(len(slots)), len(slots)):
            if i not in pick:
                gain = [
                    sum(((i, c, j, pick[j]) if i < j else (j, pick[j], i, c)) in missing for j in pick)
                    for c in range(len(slots[i]))
                ]
                pick[i] = rng.choice([c for c, g in enumerate(gain) if g == max(gain)])
        for i, j in combinations(range(len(slots)), 2):
            missing.pop((i, pick[i], j, pick[j]), None)
        made[" ".join(slots[i][pick[i]] for i in range(len(slots)) if slots[i][pick[i]])] = None
    return list(made)


def core(text: str, kind: str) -> list[str]:
    """The words of a wording that carry its meaning. For a place, that is the place."""
    words = list(dict.fromkeys(words_of(text)))
    telling = [w for w in words if w not in FILLER]
    if kind == "region":
        return [w for w in telling if w not in PAIN] or telling
    return [w for w in telling if w not in BODY] or telling or words


def alike(a: str, b: str) -> bool:
    return a == b or (min(len(a), len(b)) > 2 and SequenceMatcher(None, a, b).ratio() >= 0.66)


def one_word(a: str, b: str) -> float:
    if min(len(a), len(b)) < 4 or a[0] != b[0]:
        return 0.0
    ratio = SequenceMatcher(None, a, b).ratio()
    return ratio if ratio >= ONE_WORD else 0.0


Spelled = dict[tuple[str, str], bool]


def has_core(words: list[str], document: dict[str, Any], known: Spelled) -> bool:
    """One or two telling words must all be there, spelled roughly alike; of three, two.

    `known` remembers comparisons for one request only: typed words are private.
    """
    telling = document["core"]
    there = 0
    for t in telling:
        for w in words:
            if (w, t) not in known:
                known[w, t] = alike(w, t)
            if known[w, t]:
                there += 1
                break
    return there >= len(telling) - len(telling) // 3


def documents() -> Iterator[dict[str, Any]]:
    listed = json.loads(PHRASES.read_text(encoding="utf-8"))
    listed.pop("about")
    for kind, tags in listed.items():
        for tag, phrases in tags.items():
            seen: set[str] = set()
            for phrase in phrases:
                for text in expand(phrase, random.Random(phrase)):
                    if text not in seen:
                        seen.add(text)
                        yield {"kind": kind, "tag": tag, "text": text, "words": len(words_of(text)), "core": core(text, kind)}


def check_tags() -> None:
    graph = load_graph()
    known = {
        "region": {r.id for r in graph.regions},
        "side": {"left", "right", "both"},
        "onset": set(ONSET_LABELS),
        "duration": set(DURATION_LABELS),
        "sensation": set(SENSATION_LABELS),
        "associated": set(graph.associated_symptoms),
    }
    listed = json.loads(PHRASES.read_text(encoding="utf-8"))
    listed.pop("about")
    for kind, tags in listed.items():
        unknown = set(tags) - known[kind]
        if unknown:
            raise ValueError(f"phrases.json: unknown {kind} {sorted(unknown)}")


def _stamp() -> str:
    """Changes with the phrases or the code, so an old file is never used."""
    parts = [PHRASES, Path(__file__), Path(vector_store.__file__)]
    return hashlib.sha256(b"".join(p.read_bytes() for p in parts)).hexdigest()


def build() -> VectorStore:
    check_tags()
    store = VectorStore()
    store.fill(documents(), _stamp())
    return store


@lru_cache(maxsize=1)
def get_store() -> VectorStore:
    try:
        store = VectorStore.load(DATABASE)
        if store.stamp == _stamp():
            return store
    except (OSError, ValueError, KeyError, StopIteration):
        pass  # Missing or damaged: make it again.
    store = build()
    try:
        store.save(DATABASE)
    except OSError as exc:  # A full disk must not stop the app.
        log.warning("Phrase database not saved: %s", type(exc).__name__)
    return store


def _chunks(text: str) -> Iterator[list[str]]:
    for clause in AND.split(text):
        words = words_of(clause)
        for start in range(0, max(len(words) - OVERLAP, 1), CHUNK - OVERLAP):
            if words:
                yield words[start : start + CHUNK]


def _negated(words: list[str], start: int, end: int, document: dict[str, Any]) -> bool:
    if NEGATION.search(" ".join(words[:start]) + " "):
        return True
    return not HINDI_NOT & set(words_of(document["text"])) and bool(HINDI_NOT & set(words[start : end + 2]))


def nearest(text: str) -> dict[tuple[str, str], tuple[float, int, int]]:
    """(kind, tag) -> its best similarity and the words it covers."""
    store = get_store()
    best: dict[tuple[str, str], tuple[float, int, int]] = {}
    offset = 0
    known: Spelled = {}
    for words in _chunks(text.lower().replace("\u2019", "'")):
        vectors: dict[tuple[int, int], vector_store.Vector] = {}
        for i in store.candidates(words, CANDIDATES):
            document = store.documents[i]
            if not has_core(words, document, known):
                continue
            key = (document["kind"], document["tag"])
            for size in {document["words"] - 1, document["words"], document["words"] + 1}:
                if not 0 < size <= len(words):
                    continue
                for start in range(len(words) - size + 1):
                    span = (start, start + size)
                    if span not in vectors:
                        vectors[span] = store.embed(words[start : start + size])
                    close = store.similarity(vectors[span], i)
                    if size == document["words"] == 1:  # One misspelled word shares few letter triples.
                        close = max(close, one_word(words[start], document["text"]))
                    if close >= CLOSE and close > best.get(key, (0, 0, 0))[0]:
                        said = words[start : start + size]
                        if has_core(said, document, known) and not _negated(words, *span, document):
                            best[key] = (close, offset + start, offset + start + size)
        offset += len(words)
    return {
        key: (close, start, end)
        for key, (close, start, end) in best.items()
        if not any(
            other[0] == key[0] and c >= close + BEATEN_BY and s < end and start < e
            for other, (c, s, e) in best.items()
        )
    }


def add_suggestions(text: str, found: ParseResponse) -> ParseResponse:
    """The same reading, plus what the search thinks the person may have meant."""
    near = nearest(text)

    def tags(kind: str) -> list[str]:
        return [t for k, t in sorted(near, key=lambda n: -near[n][0]) if k == kind]

    def one(kind: str) -> Any:
        return next(iter(tags(kind)), None)

    # As with keywords, the place that is named first wins.
    places = sorted((where, t) for (k, t), (_, where, _) in near.items() if k == "region")
    place = None if found.region_id or not places else places[0][1]
    region = found.region_id or place

    skip = {*found.sensations, *found.associated, *found.negated}
    legs = {"hip", "thigh", "knee", "calf", "foot"}
    if region and region not in legs and not LEG_WORD.search(text.lower()):
        skip |= LEG_TAGS
    if region in CHEST:
        skip.add("chest_pain")
    return found.model_copy(
        update={
            "engine": "phrase-search",
            "suggested": Suggestion(
                region_id=place,
                sensations=[t for t in tags("sensation") if t not in skip],
                associated=[t for t in tags("associated") if t not in skip],
                onset=None if found.onset else one("onset"),
                duration=None if found.duration else one("duration"),
                side=None if found.side else one("side"),
            ),
        }
    )


def enabled() -> bool:
    return os.getenv("BIOSCOPE_SEARCH", "1") != "0"


def main(args: list[str]) -> None:
    if args[:1] == ["build"]:
        store = build()
        store.save(DATABASE)
        print(f"{len(store.documents)} wordings, {DATABASE.stat().st_size / 1e6:.1f} MB")
    elif args[:1] == ["search"] and len(args) > 1:
        for close, document in get_store().search(" ".join(args[1:])):
            print(f"{close:.2f}  {document['kind']}/{document['tag']:<20} {document['text']}")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
