# BioScope 3D

React + Vite + TypeScript + three.js UI in `frontend/`, FastAPI rules service in `backend/`. Run commands are in `README.md`.

## Rules

- This is an education and visit-preparation tool. Never word anything as a diagnosis or a probability.
- Triage stays deterministic. All medical content lives in `backend/app/data/anatomy_graph.json`. An LLM may turn text into tags, never decide the triage level.
- Every red-flag rule needs a `source`. Adding a symptom must never lower the triage level.
- A failed request must never leave an old "no red flag" result on screen.
- `frontend/src/lib/types.ts` mirrors `backend/app/models.py` and `profile_models.py`. Change them together.
- A rule with `"regions": "any"` holds in every place. Its symptom must be in the top-level `anywhere` list and be an emergency alone, because the page reacts to it before a place is known.
- Regions with `paired: true` exist on both sides. The graph describes one side and `frontend/src/lib/sides.ts` mirrors it. No text in the graph may name a side for them.
- `test_full_body.py` lists the known gaps: serious symptoms without a rule in older places. Never add to that list.
- Phrase search only suggests. It never applies a tag and never removes what keywords read. Never tune `phrases.json` on `evals/holdout.json`.
- What people type is health information. Never log or save it, and send it to the AI reader only after they agree. The one exception is the health profile: answers a logged-in person chooses to save, encrypted by `profile_store.py`.
- Apple's on-device reader (`backend/app/apple_reader.py`) must quote the person's words for each tag, and "Did we understand you?" shows them. It is never required: any failure gives the keyword result with a note. A late answer is awaited and dropped, never cut off, because a restart costs up to a minute and the next line would count for the next text. Tests run with it off.
- Health profiles: never log answers, names, passwords, codes or tokens, not even in an error. The login token stays in memory (`profile.ts`), never in browser storage or a cookie. Test with `BIOSCOPE_PROFILES` set to a temporary folder, never on the real one.
- A missing profile answer never means "no", and a profile never makes a result calmer. Nothing may cover an emergency (`useEmergency`).
- Topics to raise with a doctor live in `backend/app/data/topics.json`. Each needs a source page that was read, with the date and what it supports in `says`. Word them as questions, never as a diagnosis. Vector search proposes, the `when` rule decides. A topic never changes the urgency level; more urgent advice from a source goes in `note`.
- Only points the person ticked go into the brief. Nothing is ticked for them.
- Tracking (`backend/app/tracking.py`): readings are shown as typed. Never add a normal range, a color, a comment or an average. The limits in `health_points.json` only catch typing mistakes. Never convert between the two units of blood sugar.
- A saved check holds the result the server worked out that day, worded as past (`PAST_RESULT`), and never the typed text. Old checks never change a new result.
- An unknown date stays unknown (`start`, `end`) and is drawn dotted. The medicines in the answers and in the history are the same list: change both through `tracking.py`.
- Stored reports (`backend/app/report_files.py`): the app never reads a file for meaning, not for topics, results or the brief. Only the name, kind and date a person typed may appear. File titles go in a header or body, never in an address, because addresses are logged. Bytes are served as `application/octet-stream`, and the type comes from the first bytes, never from the file name.
- Anything that builds a new `Contents` must carry over `tracking` and `reports`, or a save deletes them.
- One question per screen, in everyday words (`Steps.tsx`, steps in `store.ts`). A medical term goes in brackets after the plain one, or in "Medical details". An emergency jumps to the result, and taking it back returns to the question it cut short (`resume`).
- Buttons that change the question ignore the second click of a double click (`once`), or it would skip the emergency signs.
- A calm result (routine, soon) stays hidden while an open question could raise it (`may_rise`, `holdReason`). "Today" and "Emergency" are never hidden.

## Conventions

- Body space is metres: +x patient left, +y up from the floor, +z towards the front. Height is 1.75.
- Colors: ivory is normal, amber is urgent, crimson is only for emergencies.
- The body comes from `frontend/scripts/build-anatomy.mjs`. Keep the credits in `frontend/public/anatomy/ATTRIBUTION.md` and the link to them in the app. `nerves-lungs.glb` is CC BY-SA 4.0, so keep it a separate file. Never add Z-Anatomy's kidney or inner ear: they are non-commercial.
- Animations respect `prefers-reduced-motion`.
- Scene state that changes every frame stays in refs and shader uniforms, not in React state.

## Before finishing a change

- `cd backend && python -m pytest`
- `cd frontend && npm run build`
- Look at the page at 1440 px and 390 px wide.

## Not built yet

- Clinician review of the graph
- Head, whole body, back, lower belly and arm places (stories 2 to 4 in `_bmad-output/epic-full-body`)
- Any run of the AI reader against the real API: so far only simulated replies
- Comparison of the AI reader's models on `backend/evals` (paid)
- Labels or picking for single muscles, bones and nerves: each tissue is one point cloud
