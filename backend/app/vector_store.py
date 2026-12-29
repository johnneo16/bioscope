"""A small document store with vector search: no server, no account, no download.

Documents are plain dictionaries without a fixed schema, kept one per line in a
JSON Lines file together with their vectors. A vector holds the letter triples
and words of a text. One that belongs to a single `tag` weighs most, and one that
every tag uses, such as "pain", weighs little. So "swolen caff" lands near
"swollen calf". It compares spelling, not meaning: a wording that nobody listed
and that looks like none of the listed ones is not found.
"""

from __future__ import annotations

import json
import math
import os
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable

WORD = re.compile(r"[^\W_]+(?:'[^\W_]+)?")
Vector = dict[str, float]


def words_of(text: str) -> list[str]:
    return WORD.findall(text.lower().replace("\u2019", "'"))


def features(words: list[str]) -> Counter[str]:
    found: Counter[str] = Counter()
    for word in words:
        found["=" + word] += 1
        padded = f"_{word.replace(chr(39), '')}_"
        for i in range(len(padded) - 2):
            found[padded[i : i + 3]] += 1
    return found


class VectorStore:
    def __init__(self) -> None:
        self.documents: list[dict[str, Any]] = []
        self.vectors: list[Vector] = []
        self.rarity: dict[str, float] = {}
        self.stamp = ""
        self._postings: dict[str, list[tuple[int, float]]] = {}

    def fill(self, documents: Iterable[dict[str, Any]], stamp: str = "") -> None:
        """Replace the contents. Every document needs a `text` and a `tag`."""
        self.documents, self.stamp = list(documents), stamp
        counted = [features(words_of(d["text"])) for d in self.documents]
        used_by: dict[str, set[str]] = defaultdict(set)
        for document, found in zip(self.documents, counted):
            for f in found:
                used_by[f].add(document["tag"])
        total = len({d["tag"] for d in self.documents})
        self.rarity = {f: 0.1 + math.log(total / len(tags)) for f, tags in used_by.items()}
        self.vectors = [self._weigh(c) for c in counted]
        self._index()

    def _index(self) -> None:
        postings: dict[str, list[tuple[int, float]]] = defaultdict(list)
        for i, vector in enumerate(self.vectors):
            for feature, weight in vector.items():
                postings[feature].append((i, weight))
        self._postings = dict(postings)

    def _weigh(self, counted: Counter[str]) -> Vector:
        unseen = max(self.rarity.values(), default=1.0)
        raw = {
            # Whole words count more than their pieces.
            f: (1.6 if f[0] == "=" else 1.0) * n * self.rarity.get(f, unseen)
            for f, n in counted.items()
        }
        length = math.sqrt(sum(w * w for w in raw.values())) or 1.0
        return {f: w / length for f, w in raw.items()}

    def embed(self, words: list[str]) -> Vector:
        return self._weigh(features(words))

    def candidates(self, words: list[str], limit: int) -> list[int]:
        """The documents that share the most with these words."""
        shared: dict[int, float] = defaultdict(float)
        for feature in features(words):
            rarity = self.rarity.get(feature)
            if rarity:
                for i, weight in self._postings[feature]:
                    shared[i] += weight * weight
        return sorted(shared, key=lambda i: (-shared[i], i))[:limit]

    def similarity(self, vector: Vector, i: int) -> float:
        """Cosine, 0 to 1."""
        document = self.vectors[i]
        if len(vector) > len(document):
            vector, document = document, vector
        return sum(w * document.get(f, 0.0) for f, w in vector.items())

    def search(self, text: str, limit: int = 5) -> list[tuple[float, dict[str, Any]]]:
        words = words_of(text)
        vector = self.embed(words)
        hits = [(self.similarity(vector, i), i) for i in self.candidates(words, 200)]
        return [(s, self.documents[i]) for s, i in sorted(hits, key=lambda h: (-h[0], h[1]))[:limit]]

    def save(self, path: Path) -> None:
        # Written beside the target first, so a full disk never leaves half a file.
        part = path.with_suffix(".part")
        try:
            with part.open("w", encoding="utf-8") as f:
                head = {"stamp": self.stamp, "rarity": {k: round(v, 5) for k, v in self.rarity.items()}}
                f.write(json.dumps(head, ensure_ascii=False) + "\n")
                for document, vector in zip(self.documents, self.vectors):
                    row = {**document, "vector": {k: round(v, 4) for k, v in vector.items()}}
                    f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
            os.replace(part, path)
        finally:
            part.unlink(missing_ok=True)

    @classmethod
    def load(cls, path: Path) -> VectorStore:
        store = cls()
        with path.open(encoding="utf-8") as f:
            head = json.loads(next(f))
            store.stamp, store.rarity = head["stamp"], head["rarity"]
            for line in f:
                document = json.loads(line)
                store.vectors.append(document.pop("vector"))
                store.documents.append(document)
        store._index()
        return store
