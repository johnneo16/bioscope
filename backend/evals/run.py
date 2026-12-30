"""Measure how well free text becomes tags.

    python -m evals.run                                    keywords only, free, offline
    python -m evals.run --search                           plus phrase search, free, offline
    python -m evals.run --search --apple                   plus Apple's model on this Mac, free
    python -m evals.run --ai --model claude-opus-5-5 --runs 3    calls the paid API

--holdout uses holdout.json: sentences for checking only. Never tune phrases on them.
The sentences are made up. Never add a real person's words to sentences.json.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from pathlib import Path
from typing import Any

from app.engine import LEVEL_RANK, analyze, load_graph, rule_matches
from app.models import AnalyzeRequest, ParseResponse
from app.parser import KeywordParser
from app.phrase_search import add_suggestions

SENTENCES = Path(__file__).parent / "sentences.json"
HOLDOUT = Path(__file__).parent / "holdout.json"
SENSATIONS = {"sharp", "dull", "radiating", "numbness", "tightness"}
PRICES = {  # USD per million tokens, input and output. Checked 2026-12-29.
    "claude-opus-5-5": (4.00, 20.00),
    "claude-haiku-5-5": (0.10, 0.50),
}


def load_sentences(path: Path = SENTENCES) -> list[dict[str, Any]]:
    defaults = {"absent": [], "onset": None, "duration": None, "side": None, "ok": [], "uncovered": False}
    return [{**defaults, **s} for s in json.loads(path.read_text(encoding="utf-8"))]


def outcome(region: str | None, tags: set[str], onset: str | None, duration: str | None, side: str | None):
    """(ids of the red flags that fire, urgency rank); nothing without a region."""
    if region is None:
        return set(), -1
    graph = load_graph()
    req = AnalyzeRequest(
        region_id=region, sensations=sorted(tags & SENSATIONS),
        associated=sorted(tags - SENSATIONS), onset=onset, duration=duration, side=side,
    )
    fired = {r.id for r in graph.red_flags if rule_matches(r, req)}
    return fired, LEVEL_RANK[analyze(graph, req).triage.level]


def score(want: dict[str, Any], got: ParseResponse) -> dict[str, Any]:
    tags = {*got.sensations, *got.associated}
    offered = tags | {*got.suggested.sensations, *got.suggested.associated}
    region_ok = got.region_id in want["region"] if want["region"] else got.region_id is None

    # Compare in the region the reader chose when that one is acceptable.
    region = got.region_id if region_ok else next(iter(want["region"]), None)
    flags, level = outcome(region, set(want["tags"]), want["onset"], want["duration"], want["side"])
    _, got_level = outcome(got.region_id, tags, got.onset, got.duration, got.side)
    # What the person could still reach by confirming suggestions.
    reachable: set[str] = set()
    best_level = -1
    for r in {got.region_id, got.suggested.region_id}:
        for onset in {got.onset, got.suggested.onset}:
            for duration in {got.duration, got.suggested.duration}:
                for side in {got.side, got.suggested.side}:
                    fired, rank = outcome(r, offered, onset, duration, side)
                    reachable |= fired
                    best_level = max(best_level, rank)

    expected = {("tag", t) for t in want["tags"]} | {("absent", t) for t in want["absent"]}
    actual = {("tag", t) for t in tags - set(want["ok"])} | {("absent", t) for t in got.negated}
    for field in ("onset", "duration", "side"):
        if want[field]:
            expected.add((field, want[field]))
        if getattr(got, field):
            actual.add((field, getattr(got, field)))
    return {
        "right": len(expected & actual),
        "total": len(expected | actual),
        "region_ok": region_ok,
        "wrong": sorted(f"{'-' if x in expected else '+'}{x[1]}" for x in expected ^ actual),
        # A different rule may fire instead; that is a miss only if urgency drops.
        "missed": sorted(flags - reachable) if best_level < level else [],
        "needs_confirming": bool(flags) and got_level < level <= best_level,
        "too_urgent": got_level > level,
        "extra": sorted(offered - tags - set(want["tags"]) - set(want["ok"])),
        "uncovered_missed": want["uncovered"] and not got.incomplete,
    }


async def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument("--ai", action="store_true", help="call the paid API")
    args.add_argument("--model", choices=PRICES, default="claude-opus-5-5")
    args.add_argument("--runs", type=int, default=1)
    args.add_argument("--search", action="store_true", help="add phrase search")
    args.add_argument("--apple", action="store_true", help="add Apple's on-device model")
    args.add_argument("--holdout", action="store_true")
    opt = args.parse_args()
    sentences = load_sentences(HOLDOUT if opt.holdout else SENTENCES)
    ai = None
    if opt.ai:
        import anthropic

        from app.ai_reader import AIReader, merge

        limit = len(sentences) * opt.runs
        ai = AIReader(anthropic.AsyncAnthropic(max_retries=0), opt.model, daily_limit=limit)

    apple = None
    if opt.apple:
        from app import apple_reader

        apple = apple_reader.AppleReader(timeout=100)  # Quality first; the app itself waits less.
        apple.warm_up()
        await apple._starting

    rows, seconds, cost, failed = [], [], 0.0, 0
    for _ in range(opt.runs):
        for want in sentences:
            got = KeywordParser().parse(want["text"])
            if opt.search:
                start = time.perf_counter()
                got = add_suggestions(want["text"], got)
                if not opt.apple:
                    seconds.append(time.perf_counter() - start)
            if apple:
                start = time.perf_counter()
                try:
                    got = apple_reader.merge(want["text"], await apple.read(want["text"]), got)
                except Exception as exc:
                    failed += 1
                    print(f"FAILED {type(exc).__name__}: {want['text']}")
                seconds.append(time.perf_counter() - start)
            if ai:
                start = time.perf_counter()
                ai.usage = None
                try:
                    got = merge(want["text"], await ai.read(want["text"]), got)
                except Exception as exc:
                    failed += 1
                    print(f"FAILED {type(exc).__name__}: {want['text']}")
                seconds.append(time.perf_counter() - start)
                if ai.usage:
                    price_in, price_out = PRICES[opt.model]
                    cost += ai.usage.input_tokens * price_in / 1e6
                    cost += ai.usage.output_tokens * price_out / 1e6
            rows.append((want, score(want, got)))

    for want, s in rows:
        if s["missed"] or s["extra"] or s["wrong"] or not s["region_ok"]:
            notes = [*s["wrong"], *([] if s["region_ok"] else ["wrong region"])]
            missed = f"  MISSED RED FLAG {', '.join(s['missed'])}" if s["missed"] else ""
            if s["extra"]:
                notes.append(f"suggested wrongly: {', '.join(s['extra'])}")
            print(f"[{want['kind']}] {want['text']}\n    {' '.join(notes)}{missed}")

    if apple:
        await apple.close()
    n = len(rows)
    right, total = sum(s["right"] for _, s in rows), sum(s["total"] for _, s in rows)
    print(f"\nReader: {opt.model if ai else 'with Apple on-device model' if apple else 'keywords + phrase search' if opt.search else 'keywords'}, {len(sentences)} sentences x {opt.runs}")
    print(f"Tags right:              {right / total:.0%}  (goal 95%)")
    print(f"Region right:            {sum(s['region_ok'] for _, s in rows)}/{n}")
    print(f"Red flags missed:        {sum(bool(s['missed']) for _, s in rows)}/{n}  (goal 0)")
    print(f"Only after confirming:   {sum(s['needs_confirming'] for _, s in rows)}/{n}")
    print(f"Too urgent:              {sum(s['too_urgent'] for _, s in rows)}/{n}")
    print(f"Unread part not flagged: {sum(s['uncovered_missed'] for _, s in rows)}/{n}")
    print(f"Wrong suggestions:       {sum(len(s['extra']) for _, s in rows)} in {sum(bool(s['extra']) for _, s in rows)} sentences")
    if apple:
        seconds.sort()
        print(f"No answer:               {failed}/{n}")
        late = sum(s > apple_reader.TIMEOUT_SECONDS for s in seconds)
        print(f"Too late for the app:    {late}/{n}")
        print(f"Time:                    median {seconds[len(seconds) // 2]:.1f} s, slowest {seconds[-1]:.1f} s")
    elif opt.search:
        print(f"Slowest search:          {1000 * max(seconds):.0f} ms")
    if ai:
        seconds.sort()
        print(f"Failed:                  {failed}/{n}")
        print(f"Time:                    median {seconds[n // 2]:.1f} s, slowest {seconds[-1]:.1f} s")
        print(f"Cost:                    ${cost:.3f} in all, ${1000 * cost / n:.2f} per 1,000")


if __name__ == "__main__":
    asyncio.run(main())
