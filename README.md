# BioScope 3D

Explore the body in 3D, see where pain can be referred, and prepare a clear brief for a doctor.

**For education and pre-visit preparation only. Not a medical diagnosis.** The rules and texts have not been reviewed by a clinician. Get that review before real people use it.

## Run it

You need Python 3.10+ and Node 22.12+.

**Terminal 1, API:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

**Terminal 2, UI:**

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The API docs are at http://localhost:8000/docs.

### One process

```bash
cd frontend && npm install && npm run build
cd ../backend && source .venv/bin/activate && uvicorn app.main:app --port 8000
```

FastAPI then serves the built UI at http://localhost:8000. Build before you start the API.

## Check it

```bash
cd backend && source .venv/bin/activate && python -m pytest
cd frontend && npm run build        # type-checks, then bundles
```

```bash
curl -s localhost:8000/api/analyze -H 'Content-Type: application/json' \
  -d '{"region_id":"heart","sensations":["tightness","radiating"]}'
```

The response has `"level": "emergency"`.

## API

| Endpoint | What it does |
| --- | --- |
| `GET /api/regions` | Regions, anchors, nerve supply, pathway control points, possible red flags |
| `POST /api/analyze` | Tags in; triage level, matched rules, reasoning and three questions out |
| `POST /api/parse-symptoms` | Free text in, standard tags out. A keyword stub for now |
| `GET /api/health` | Status and graph version |

## Where things are

```
backend/app/data/anatomy_graph.json   all medical content and rules
backend/app/engine.py                 rule matching and reasoning text
backend/app/parser.py                 free-text parser, the LLM plug-in point
frontend/src/store.ts                 zustand state and the analyze call
frontend/src/components/BodyScannerCanvas.tsx   scene, camera, pathways
frontend/src/three/proceduralAnatomy.ts         the built-in body
frontend/src/three/useGltfAnatomy.ts            .glb loader
```

## How triage works

- A rule fires when every condition in its `when` block holds. The highest level wins.
- Levels are `routine`, `soon`, `urgent` and `emergency`. Adding a symptom can never lower the level, and a test checks this.
- Each region has a baseline. Chest regions start at `soon`.
- If the API fails, the UI clears the old result and says that nothing was checked.
- The server refuses to start if the graph has a broken reference or a rule that no one could trigger.

## Extend it

**Use a real anatomy model.** Put a `.glb` in `frontend/public/`, set `VITE_BODY_GLB_URL=/your-file.glb` in `frontend/.env.local`, and restart. Meshes are matched by name (`heart`, `skull`, `aorta` and so on). Missing parts use the built-in ones. The model must be Y-up and face +Z. Pathways and markers keep their coordinates from `anatomy_graph.json`, so adjust those to fit your model. Check the licence and attribution terms of BodyParts3D or Z-Anatomy before you ship them.

**Plug in an LLM.** Write a class with `parse(text) -> ParseResponse` and return it from `get_parser()` in `parser.py`. Keep triage in the rules: the model should only produce tags.

**Change medical content.** Edit `anatomy_graph.json`, then run the tests.
