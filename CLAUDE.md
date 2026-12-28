# BioScope 3D

React + Vite + TypeScript + three.js UI in `frontend/`, FastAPI rules service in `backend/`. Run commands are in `README.md`.

## Rules

- This is an education and visit-preparation tool. Never word anything as a diagnosis or a probability.
- Triage stays deterministic. All medical content lives in `backend/app/data/anatomy_graph.json`. An LLM may turn text into tags, never decide the triage level.
- Every red-flag rule needs a `source`. Adding a symptom must never lower the triage level.
- A failed request must never leave an old "no red flag" result on screen.
- `frontend/src/lib/types.ts` mirrors `backend/app/models.py`. Change both together.

## Conventions

- Body space is metres: +x patient left, +y up from the floor, +z towards the front. Height is 1.75.
- Colors: cyan is normal, amber is urgent, crimson is only for emergencies.
- Animations respect `prefers-reduced-motion`.
- Scene state that changes every frame stays in refs and shader uniforms, not in React state.

## Before finishing a change

- `cd backend && python -m pytest`
- `cd frontend && npm run build`
- Look at the page at 1440 px and 390 px wide.

## Not built yet

- Clinician review of the graph
- LLM parser behind `get_parser()`
- Real anatomy model through `VITE_BODY_GLB_URL`
- Muscle detail: the musculoskeletal layer shows bones and a contour shell only
