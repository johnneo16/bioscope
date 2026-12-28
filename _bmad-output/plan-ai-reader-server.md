---
title: 'Plain-language symptoms, stage 1: test sentences, AI reader and fallback'
type: feature
ticket: ''
created: '2026-12-29'
status: built
baseline_revision: 'ce62216214022a2307101d2a018bd12b1bf8215b'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context: ['CLAUDE.md', '_bmad-output/plan-plain-language-symptoms.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The keyword parser misses serious everyday descriptions and picks up other people's symptoms.

**Approach:** Add a server-side reader that asks a Claude model for the app's existing tags, with keyword matching as fallback, and 60 sentences to measure both. Success: every failure path is proven with simulated replies, and the app behaves as before because no screen turns the reader on.

## Boundaries & Constraints

**Always:** Rules decide urgency. The model returns only known tags. AI runs only when the request says the person agreed and the server switch is on. Text is never logged or saved. Anything only keywords found is offered as a suggestion.

**Never:** Real API calls, account or key setup, screen changes, new symptoms or rules. The $3 comparison and the screen are later stages.

## I/O & Edge-Case Matrix

| Scenario | Expected |
|---|---|
| No agreement in the request | Keyword result, model not called |
| Switch off, daily limit reached, timeout over 6 s, network or API error, refusal, cut-off or invalid reply, unknown tag | Keyword result, `ai_unavailable: true` |
| Model unsure of a tag | In `suggested`, not in the result |
| Keywords found something the model did not | In `suggested` |
| Part of the text fits no tag | `incomplete: true`; quotes only if they really occur in the text |
| Text contains instructions | Output still limited to known tags; urgency unchanged |

</frozen-after-approval>

## Code Map

- `backend/app/parser.py` -- `KeywordParser`, kept as is and used as fallback
- `backend/app/routes.py` -- `post_parse_symptoms`
- `backend/app/models.py` / `frontend/src/lib/types.ts` -- mirrored contract
- `backend/app/engine.py` -- `analyze`, `rule_matches`; not changed

## Tasks & Acceptance

- [x] `backend/app/models.py`, `frontend/src/lib/types.ts` -- `use_ai`, `suggested`, `not_covered`, `incomplete`, `ai_unavailable`
- [x] `backend/app/ai_reader.py` -- request, validation, merge, limits
- [x] `backend/app/routes.py` -- choose reader
- [x] `backend/tests/test_ai_reader.py` -- every matrix row, through the real SDK with a simulated network
- [x] `backend/evals/` -- 60 sentences and measuring script
- [x] `README.md`, `CLAUDE.md`, `requirements.txt`

## Implementation Notes

- The project plan was approved in chat on 2026-12-29, including this stage, so the workflow's own checkpoint was not repeated.

- Keyword baseline on the 60 sentences: see `python -m evals.run`.
- Reviewed by the implementer only; no separate review agent was used.

## Plan Change Log

## Review Triage Log

- medium, fixed: medical hints in the model's instructions broke the project rule on medical content and coached the test.
- low, fixed: two test sentences had doubtful expected answers.

## Verification

- `cd backend && python -m pytest`
- `cd backend && python -m evals.run`
- `cd frontend && npm run build`
