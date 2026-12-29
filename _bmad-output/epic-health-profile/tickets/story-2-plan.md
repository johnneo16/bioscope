---
type: story
title: "Topics worth raising, and the profile in results and the brief"
status: built
covers: [REQ-07, REQ-08]
---

# Topics worth raising, and the profile in results and the brief

## Decisions

- Topics are in `backend/app/data/topics.json`, each with an NHS page read on 2026-12-29.
- Search proposes, a fixed rule decides (INV-2). A test compares the search with trying every rule.
- Topics do not change the urgency level. Where a source is more urgent than the result for a person with a condition, its advice is shown above the result. Turning these into red-flag rules needs a clinician and the owner's approval.
- Nothing is ticked for the brief in advance. The drawing showed ticks; the epic asks for agreement.
- Weight and height are not judged, following the measurement rule.
- A typed condition is only used after the person says it is the same as a listed one.

## No topic yet

Depression or anxiety, cancer, and family history of diabetes or blood clots. The pages read did not support a clear question for them on their own.

## Open

- Clinician review of all topics.
- Sources are UK pages. Screening ages and services differ in other countries.
