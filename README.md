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
| `POST /api/parse-symptoms` | Free text in, standard tags out. Keywords by default; `use_ai: true` asks the AI reader |
| `GET /api/health` | Status and graph version |

## Where things are

```
backend/app/data/anatomy_graph.json   all medical content and rules
backend/app/engine.py                 rule matching and reasoning text
backend/app/parser.py                 free-text parser by keywords, the fallback
backend/app/ai_reader.py              free-text reader by a Claude model, off by default
backend/app/apple_reader.py           free-text reader by Apple's model on this Mac, optional
backend/apple/                        the Swift program behind it
backend/app/phrase_search.py          "did you mean" by vector search over listed wordings
backend/app/vector_store.py           the document store with vectors behind it
backend/evals/                        86 test sentences and the script that scores a reader
frontend/src/lib/sides.ts             left, right or both: mirrors a place
frontend/src/store.ts                 zustand state and the analyze call
frontend/src/components/Steps.tsx     the questions, one per screen
frontend/src/components/ResultView.tsx          what to do, why, possible causes
frontend/src/components/BodyScannerCanvas.tsx   scene, camera, pathways
frontend/src/components/Leaders.tsx             side labels and dotted lines
frontend/src/three/anatomy.ts                   loads the 3D body
frontend/scripts/build-anatomy.mjs              builds the 3D body from open data
```

## How a check goes

1. The person says what is wrong in their own words, taps the body or picks a place.
2. After a text, "Did we understand you?" lists what was read, with the words it came from. Wrong lines can be removed.
3. Emergency signs, then how it feels, what else there is and when it started, one question per screen. What the text already answered is skipped.
4. The result says what to do first, then why, then possible causes. Medical details are folded away at the end.

An emergency ends the questions at once. If it was a mistake and is taken back, the questions go on where they stopped.

## How triage works

- A rule fires when every condition in its `when` block holds. The highest level wins.
- Levels are `routine`, `soon`, `urgent` and `emergency`. Adding a symptom can never lower the level, and a test checks this.
- Twelve signs, such as face drooping or a seizure, are an emergency in every place.
- Lungs, kidneys and leg places ask for left, right or both. Some signs are more urgent on both sides.
- Each region has a baseline. Chest regions start at `soon`.
- If the API fails, the UI clears the old result and says that nothing was checked.
- The server refuses to start if the graph has a broken reference or a rule that no one could trigger.

## Extend it

**Change the 3D body.** The two files in `frontend/public/anatomy/` come from `frontend/scripts/build-anatomy.mjs`. Its header lists the tools it needs, and `ATTRIBUTION.md` names the exact source commits. Pathways and markers live in `anatomy_graph.json`, so move those too if the body changes.

**Phrase search.** Free text is read by keywords, and then compared with about 4,000 stored wordings (English, slang, misspellings, Hinglish) by vector search. It runs on this machine and costs nothing. `backend/app/data/phrases.json` lists the wordings with choices, and `backend/app/phrase_search.py` expands them so that every pair of choices is stored at least once. The document database `phrases.db.jsonl` is made at the first start and again whenever the list changes. A match is only ever a "Did you mean...?" question. The vectors compare spelling, not meaning, so a wording nobody listed can still be missed. `BIOSCOPE_SEARCH=0` turns it off. Try it: `cd backend && python -m app.phrase_search search "saans phool rahi"`.

**Health profile.** A person can keep a profile on this computer: a login, a short onboarding, and dated health points. Each profile is one file in `~/Library/Application Support/BioScope 3D/profiles` (`BIOSCOPE_PROFILES` changes the folder). Only the name is readable in it. The rest is encrypted with AES-256-GCM under a random key, which the password or the recovery code unlocks through scrypt. Without both, nobody can open it. The key stays in the server's memory while the profile is open, 15 idle minutes lock it, and so does reloading the page or restarting the server. The profile addresses answer only on localhost. `backend/app/data/health_points.json` lists the conditions offered and which organ each one lights up.

**Topics to raise with a doctor.** `backend/app/data/topics.json` links health points, and symptoms while one is checked, to questions for a doctor. Each topic names the answers behind it and an NHS page that was read. `backend/app/topics.py` puts them in a local vector store: the search proposes topics, and a fixed rule on the given answers decides. The same search asks whether a typed condition, such as "hypertension", is one from the list. Topics never change the urgency level. The advice follows UK pages and has not been reviewed by a clinician.

**Tracking.** A person with a profile can keep symptom checks, readings (blood pressure, weight, pulse, blood sugar) and medicines over time. Everything sits in the same encrypted file. A check is saved only on a click: the place, the choices, the date and the result, which the server works out again, but not the typed text. Readings are drawn as they were typed. The app does not judge them and gives no warning about a high or low one. Medicine changes keep their dates, and a date nobody gave stays unknown. All of it can be ticked for the brief.

**Reports and files.** A person with a profile can keep PDFs and photos of test results, scans and letters (25 MB each, 500 MB in all). Each one is encrypted with the key of the profile, in a folder next to the profile file. The app stores and shows them and never reads or explains them. Only the name, kind and date can be ticked for the brief. Copies can be saved from Settings, and those are not encrypted.

**Reading on this Mac.** With Apple Intelligence turned on (macOS 26 or later, Xcode installed), run `backend/apple/build.sh` once and restart the API. Apple's on-device model then reads the text as well: free, and nothing leaves the computer. It must quote the person's words for every symptom, a symptom without a real quote is dropped, and one quoted from a denial ("no fever") is only asked about. Side, start and duration still come from keywords. It takes 2 to 8 seconds, and much longer when the Mac is busy or short of memory. After 3 seconds the page offers "Don't wait". After 12 seconds, or if the model refuses, the keyword result is shown with a note, and for the next minute nobody waits for the model. The first minute after a start also uses keywords. `BIOSCOPE_APPLE=0` turns it off. Without the built program nothing changes.

**AI reader.** `backend/app/ai_reader.py` can ask a Claude model to turn free text into the app's tags. The rules still decide urgency. It is off, so the app shows no AI option. With the switch on, the text box offers it behind a notice, asks "Did you mean...?" when unsure, and quotes what it could not check. It runs only when the server has `BIOSCOPE_AI=1` and the request has `use_ai: true`, which must mean the person agreed to send their text to Anthropic. Any failure, or no answer in 6 seconds, gives the keyword result with `ai_unavailable: true`.

| Variable | Default |
|---|---|
| `BIOSCOPE_AI` | off; `1` turns it on |
| `BIOSCOPE_AI_MODEL` | `claude-opus-5-5` |
| `BIOSCOPE_AI_DAILY_LIMIT` | `200` requests per server process |

It uses the Anthropic SDK's normal sign-in: `ant auth login` or `ANTHROPIC_API_KEY` (ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart). Do not set `ANTHROPIC_LOG=debug`: it can write what people typed to the log.

**Score a reader.** `cd backend && python -m evals.run` scores the keywords, free and offline. Add `--search` for the phrase search, and `--holdout` for sentences that must never be used for tuning. Add `--apple` for Apple's model on this Mac. Adding `--ai` calls the paid API.

**Change medical content.** Edit `anatomy_graph.json`, then run the tests.

## Anatomy credits

The body is adapted from open data, and these credits have to stay visible in the app:

- `body.glb`: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International
- `nerves-lungs.glb`: Z-Anatomy and BodyParts3D, CC BY-SA 4.0. Adaptations of this file must keep the same licence.

Full credits and changes: `frontend/public/anatomy/ATTRIBUTION.md`.
