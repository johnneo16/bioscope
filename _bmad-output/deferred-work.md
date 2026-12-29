- source_plan: `_bmad-output/epic-full-body/tickets/story-people-can-check-their-legs-left-or-right-plan.md`
  summary: Nine symptom and place pairs in older places are offered without a rule of their own.
  evidence: `KNOWN_GAPS` in `backend/tests/test_full_body.py`; for example an injury with the kidneys, or a severe headache with the neck. A clinician should say what they need.
- source_plan: `_bmad-output/epic-full-body/tickets/story-people-can-check-their-legs-left-or-right-plan.md`
  summary: Keyword reading misses red flags in 25 of 86 made-up sentences, mostly misspellings and Hinglish.
  evidence: `python -m evals.run`. The AI reader is meant to fix this and is still off.
