---
title: 'People can check their legs, left or right'
type: feature
ticket: '1'
created: '2026-12-29'
status: built
baseline_revision: 'fc3ae4ed6e97050502f8ccafa2ac49396cab8da3'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context: ['_bmad-output/epic-full-body/epic-full-body.md', '_bmad-output/epic-full-body/design/full-body-screens.png', 'CLAUDE.md']
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-08, REQ-09, REQ-10, REQ-11, INV-1, INV-2, INV-3, INV-4, INV-5

**Problem:** The app covers 9 places between neck and kidneys, has no left or right, and misses emergencies that do not belong to one place.

**Approach:** Add five leg places, a side choice, an area list, and emergency signs whose rules apply in every place. The owner approved the screens, the 28 places and the anywhere signs on 2026-12-29, and chose "possible causes", never a named diagnosis.

## Boundaries & Constraints

**Always:** INV-1 fixed rules; INV-2 a source that was read; INV-3 never lower; INV-4 no diagnosis; INV-5 existing places never less urgent.

**Never:** Head, whole body, belly, back or arm places (stories 2 to 4). Logins and health tracking (a separate epic). Turning AI on.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-04 | Possible clot | Left calf, dull, swelling | Today | - |
| REQ-04 | Clot and lungs | Same, short of breath | Emergency | - |
| REQ-04 | Sudden cold leg | Any leg place, cold or pale, sudden | Emergency | - |
| REQ-03 | Anywhere sign | Face drooping, every place | Emergency | - |
| REQ-02 | Side in the brief | Left calf | Brief says left | Side not chosen: brief says so |
| REQ-02 | Both sides | Leg pain that spreads, both | Emergency | - |
| REQ-09 | No place named | "My leg is swollen" | Asks for the place, keeps the symptom, no calm result | - |
| REQ-09 | Anywhere sign, no place | "My face is drooping" | Says to get emergency help before a place is chosen | - |
| REQ-11 | Serious symptom, no rule | Any offered pair | A test fails | - |

</frozen-after-approval>

## Code Map

- `backend/app/data/anatomy_graph.json` -- places, symptoms, rules, sources
- `backend/app/models.py`, `frontend/src/lib/types.ts` -- mirrored shapes: `area`, `paired`, `side`, `anywhere`
- `backend/app/engine.py` -- `validate_references`, `rule_matches`, `may_rise`
- `backend/app/parser.py` -- keyword patterns; `backend/app/ai_reader.py` -- builds its instructions from the graph
- `backend/evals/sentences.json` -- made-up sentences
- `frontend/src/store.ts` -- `select`, `applyParsed`, entries; `frontend/src/lib/sides.ts` (new) -- mirrors a place
- `frontend/src/components/` -- `InspectorPanel` (list, side, signs), `BodyScannerCanvas`, `Leaders`, `ReviewCards`, `BriefModal`

## Tasks & Acceptance

**Execution:**
- [x] models, engine: side, areas, rules for any place, start-up checks
- [x] graph: five leg places, symptoms, rules, sources
- [x] parser, AI reader: places, sides, symptoms
- [x] tests and sentences, including the matrix above
- [x] web: area list, side choice, both markers, emergency signs, brief
- [x] look at 1440 and 390 px; update README and CLAUDE.md

**Acceptance Criteria:**
- REQ-01: WHEN no place is chosen, the app shall list places by body area, one area open at a time.
- INV-5: The app shall give no existing place a less urgent result than before.

## Implementation Notes

- Checkpoint 1: the owner approved screens, places and signs in chat and asked to build, so no second approval was asked.
- The code is written in the main session, not by a subagent, because the owner did not ask for subagents.

- Text that names a leg but no part of it carries `area: legs`, so the page asks "Which part of the leg?".
- With no side chosen, the page sends `both` as an open question, so a calm result waits for the side only when it matters.
- The kidney pathways now describe one side ("Flank to groin, same side"), because the page mirrors them.
- Existing places: 18,846 combinations compared with the old rules, none lower.

## Plan Change Log

## Review Triage Log

Reviewed by the author in the main session. No independent reviewer ran (`lenses_ran` is empty), because the owner did not ask for subagents.

| Finding | Verdict | Route |
|---|---|---|
| Text about a leg could replace an emergency on screen | high | patched, `applyParsed` keeps the open region |
| "I can't control my bladder" was not read | high | patched in the parser, with a test |
| Phones hid the leg markers on the first screen | medium | patched in `insetsFor` |
| One lung or kidney lit up both | low | patched with `uSide` |
| The clot question appeared twice in the calf brief | low | patched in the graph |
| Serious symptoms without a rule in older places | medium | listed as `KNOWN_GAPS`, for the clinician |

## Design Notes

- A rule for every place has `"regions": "any"`. Its symptoms must be in the top-level `anywhere` list, and each one must give an emergency alone. The server checks this at start-up, so the page can react to such a sign before a place is known.
- Lungs and kidneys also have two sides, so they get the choice too. Marker data stays on one side and the page mirrors it.
- Cold or pale skin follows the NCEPOD leaflet (any of the six signs, when sudden). It is the only source that says so for legs.

## Verification

**Commands:**
- `cd backend && .venv/bin/python -m pytest` -- expected: all pass
- `cd backend && .venv/bin/python -m evals.run` -- expected: no missed red flag in the new leg sentences
- `cd frontend && npm run build` -- expected: passes
