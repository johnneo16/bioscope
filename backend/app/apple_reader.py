"""Free text -> standard tags, by Apple's on-device model. Nothing leaves this Mac.

A small Swift program (`backend/apple/reader.swift`) talks to the model. The model
must quote the person's words for every tag, and a tag without a real quote is
dropped. It is not asked about side, start, duration or what is absent: in trials it
invented those, so keywords keep that job. Like every reader here it only picks tags;
the rules in anatomy_graph.json decide the urgency.

Never log the text or a reply.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field

from .ai_reader import SENSATIONS, _squash, symptom_labels
from .engine import load_graph
from .models import ParseResponse

log = logging.getLogger("bioscope.apple")

HERE = Path(__file__).resolve().parent
PROGRAM = HERE.parent / "apple" / "reader"
INSTRUCTIONS = HERE / "data" / "apple_instructions.txt"
# About 2 seconds on a free Mac, far more on a busy one. Then keywords must do.
TIMEOUT_SECONDS = 8.0
START_SECONDS = 60.0
NEGATION = re.compile(r"\b(no|not|never|without|none|nor|cannot|can't|don't|doesn't|didn't|haven't|isn't|nahi|nahin)\b")
PLAIN_PAIN, NO_TAG, NO_PLACE = "pain", "no_tag", "unclear"


class AppleReadError(RuntimeError):
    """The message must not contain the person's text."""


class Finding(BaseModel):
    words: str
    tag: str


class Reading(BaseModel):
    findings: list[Finding] = Field(max_length=20)
    region: str


class AppleReader:
    engine = "apple"

    def __init__(self, program: Path = PROGRAM, timeout: float = TIMEOUT_SECONDS):
        graph = load_graph()
        self.program = program
        self.timeout = timeout
        regions = [r.id for r in graph.regions]
        self.setup = {
            "instructions": INSTRUCTIONS.read_text(encoding="utf-8"),
            # The model leans to the first choice, and a skin problem is the rare one.
            "regions": sorted(regions, key=lambda r: r == "chest_skin") + [NO_PLACE],
            "tags": [PLAIN_PAIN, *symptom_labels(graph), NO_TAG],
        }
        self._process: asyncio.subprocess.Process | None = None
        self._starting: asyncio.Task[None] | None = None
        self._busy = asyncio.Lock()
        # False once the Mac says that its model cannot be used.
        self.available = True

    async def _ask(self, message: dict[str, object]) -> dict[str, object]:
        process = self._process
        if process is None or process.stdin is None or process.stdout is None:
            raise AppleReadError("not running")
        process.stdin.write(json.dumps(message).encode() + b"\n")
        await process.stdin.drain()
        line = await process.stdout.readline()
        if not line:
            raise AppleReadError("stopped")
        return json.loads(line)

    async def _start(self) -> None:
        try:
            self._process = await asyncio.create_subprocess_exec(
                str(self.program),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            async with asyncio.timeout(START_SECONDS):
                answer = await self._ask(self.setup)
            self.available = answer.get("ready") is True
            if not self.available:
                raise AppleReadError(f"not ready: {answer.get('reason')}")
        except Exception as exc:
            log.warning("Apple reader did not start: %s", type(exc).__name__)
            self._stop()

    def _stop(self) -> None:
        process, self._process = self._process, None
        if process is not None and process.returncode is None:
            process.kill()

    def warm_up(self) -> None:
        """Start in the background. Until it is ready, `read` fails at once."""
        if self._starting is None or self._starting.done():
            self._starting = asyncio.create_task(self._start())

    async def close(self) -> None:
        if self._starting is not None:
            self._starting.cancel()
        self._stop()

    async def read(self, text: str) -> Reading:
        async with asyncio.timeout(self.timeout):
            if self._process is None:
                self.warm_up()
            if self._starting is not None:
                await asyncio.shield(self._starting)
            async with self._busy:  # One text at a time; whoever waits harms nobody.
                try:
                    answer = await self._ask({"text": text})
                except BaseException:
                    # A late answer would be taken for the answer to the next text.
                    self._stop()
                    self.warm_up()
                    raise
        if "reading" not in answer:
            raise AppleReadError(str(answer.get("error")))
        return Reading.model_validate(answer["reading"])


def merge(text: str, reading: Reading, base: ParseResponse) -> ParseResponse:
    """The keyword result `base`, plus what the model found and can quote."""
    graph = load_graph()
    known = symptom_labels(graph)
    squashed = _squash(text)
    quotes: dict[str, str] = {}
    for f in reading.findings:
        words = _squash(f.words)
        if f.tag in known and words and words in squashed:
            quotes.setdefault(f.tag, f.words.strip())

    have = {*base.sensations, *base.associated}
    # "No fever" is easily read as a fever: ask, do not decide.
    disputed = [
        t for t, q in quotes.items()
        if t not in have and (t in base.negated or NEGATION.search(q.lower().replace("\u2019", "'")))
    ]
    new = [t for t in quotes if t not in have and t not in disputed]

    region, hint = base.region_id, base.suggested.region_id
    place = reading.region if reading.region in {r.id for r in graph.regions} else None
    if region is None and base.area is None and place:
        region, hint = place, None if hint == place else hint

    def maybe(old: list[str], sensation: bool) -> list[str]:
        items = [*old, *(t for t in disputed if (t in SENSATIONS) is sensation)]
        return [t for t in dict.fromkeys(items) if t not in new]

    return base.model_copy(
        update={
            "engine": AppleReader.engine,
            "region_id": region,
            "sensations": [*base.sensations, *(t for t in new if t in SENSATIONS)],
            "associated": [*base.associated, *(t for t in new if t not in SENSATIONS)],
            "negated": [t for t in base.negated if t not in disputed],
            "suggested": base.suggested.model_copy(
                update={
                    "region_id": hint,
                    "sensations": maybe(base.suggested.sensations, True),
                    "associated": maybe(base.suggested.associated, False),
                }
            ),
            "quotes": {t: q for t, q in quotes.items() if t not in disputed},
        }
    )


@lru_cache(maxsize=1)
def get_apple_reader() -> AppleReader | None:
    """FastAPI dependency. None until `backend/apple/build.sh` was run, or with BIOSCOPE_APPLE=0."""
    if os.getenv("BIOSCOPE_APPLE") == "0" or not PROGRAM.is_file():
        return None
    return AppleReader()
