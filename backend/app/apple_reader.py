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
import time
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
# 2 to 8 seconds on a free Mac, far more on a busy one. Then keywords must do.
TIMEOUT_SECONDS = 12.0
# The first answer after a start can take most of a minute.
START_SECONDS = 120.0
STUCK_SECONDS = 120.0
# After a late answer nobody waits for the model for this long.
REST_SECONDS = 60.0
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
        self._late: asyncio.Task[dict[str, object]] | None = None
        self._rest_until = 0.0
        self._closing = False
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
            async with asyncio.timeout(START_SECONDS):
                await self._ask({"text": "my knee hurts"})  # Made up, only to load the model.
        except Exception as exc:
            log.warning("Apple reader did not start: %s", type(exc).__name__)
            self._stop()

    def _stop(self) -> None:
        process, self._process = self._process, None
        if process is not None and process.returncode is None:
            process.kill()

    def warm_up(self) -> None:
        """Start in the background. Until it is ready, `read` fails at once."""
        if not self._closing and (self._starting is None or self._starting.done()):
            self._starting = asyncio.create_task(self._start())

    async def close(self) -> None:
        self._closing = True  # A cancelled answer must not start the program again.
        tasks = [t for t in (self._starting, self._late) if t is not None]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._stop()
        self._closing = False

    async def _answer(self, text: str) -> dict[str, object]:
        async with self._busy:  # One text at a time.
            try:
                async with asyncio.timeout(STUCK_SECONDS):
                    return await self._ask({"text": text})
            except BaseException:
                # The next line would be the answer to this text, not to the next one.
                self._stop()
                self.warm_up()
                raise

    async def read(self, text: str) -> Reading:
        """Fails after `timeout`, and at once while the model is starting or known to be slow."""
        if self._process is None:
            self.warm_up()
        if self._starting is not None and not self._starting.done():
            raise AppleReadError("starting")
        if self._late is not None and not self._late.done():
            raise AppleReadError("still busy")
        if time.monotonic() < self._rest_until:
            raise AppleReadError("slow")
        task = asyncio.create_task(self._answer(text))
        done, _ = await asyncio.wait({task}, timeout=self.timeout)
        if not done:
            # Let it finish and drop the answer. A restart would cost far more time.
            task.add_done_callback(lambda t: t.cancelled() or t.exception())
            self._late = task
            self._rest_until = time.monotonic() + REST_SECONDS
            raise TimeoutError
        answer = task.result()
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
