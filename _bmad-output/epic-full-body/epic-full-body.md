---
type: epic
title: "People can check any part of the body"
sources: ['CLAUDE.md', 'README.md']
companions: ['_bmad-output/epic-full-body/design/full-body-screens.png']
refined: false
risk: high
---

# People can check any part of the body

## Description

Today the app covers 9 places between the neck and the kidneys. This epic takes it to 28: every main body area, left and right sides, and one entry for symptoms with no single place. The 3D body already reaches from head to feet, so most of the work is regions, rules, text reading and the region list.

## Outcome

An adult can pick or describe a symptom anywhere on the body and get a level that comes from a sourced rule.

## The 28 places

New places are in **bold**.

| Area | Places |
| --- | --- |
| Whole body | **All over, or no one place** |
| Head & face | **Head**, **Eyes**, **Ears**, **Nose & Sinuses**, **Mouth & Jaw**, **Throat** |
| Neck & chest | Neck, Chest Skin, Chest Wall, Heart, Lungs |
| Belly & pelvis | Liver & Gallbladder, Stomach, Kidneys, **Lower Belly**, **Bladder & Pelvis**, **Groin & Genitals** |
| Back | **Upper Back**, **Lower Back** |
| Arms | Shoulder (today left only, **both sides**), **Upper Arm & Elbow**, **Wrist & Hand** |
| Legs | **Hip**, **Thigh**, **Knee**, **Calf & Shin**, **Ankle & Foot** |

## Invariants

- **INV-1 — Fixed rules:** The rule engine shall set every level from `anatomy_graph.json` alone.
- **INV-2 — Sources:** Every red-flag rule shall name a public health source that was read when the rule was written.
- **INV-3 — Never lower:** Adding a symptom shall never lower the level.
- **INV-4 — No diagnosis:** The app shall never word a result as a diagnosis or a probability.
- **INV-5 — Existing results:** Results for the 9 existing places shall never become less urgent.

## Requirements

- **REQ-01 — Area list:** WHEN no place is chosen, the app shall list places by body area, one area open at a time.
- **REQ-02 — Sides:** WHERE a place has two sides, the app shall ask for left, right or both, and show the side in the brief.
- **REQ-03 — Signs that count anywhere:** WHEN a sign on the anywhere list is present, the rule engine shall apply its rule in every place.
- **REQ-04 — Legs:** The app shall cover the five leg places with rules, pathways and questions.
- **REQ-05 — Head and whole body:** The app shall cover the six head places and the whole-body entry.
- **REQ-06 — Belly and pelvis:** The app shall cover the three new belly places and show bowel, bladder, spleen and pancreas in 3D.
- **REQ-07 — Back and arms:** The app shall cover both back places, both shoulders and the two new arm places.
- **REQ-08 — Text reading:** The keyword reader and the AI reader's fixed instructions shall know every place, side and symptom.
- **REQ-09 — Unknown text:** IF text names no known place, THEN the app shall ask for the place and show no calm result.
- **REQ-10 — Test sentences:** Each story shall add made-up test sentences for its places, including every new emergency rule.
- **REQ-11 — No silent gap:** IF a serious symptom has no rule in a place that offers it, THEN a test shall fail.

## Signs that count anywhere (draft, for REQ-03)

Emergency: face drooping, slurred speech, sudden weakness on one side, sudden loss of sight, new confusion, a seizure, struggling to breathe, swollen tongue or throat, a rash that does not fade under a glass, coughing or vomiting blood, heavy bleeding, thoughts of suicide or self-harm.

## Sources read on 2026-12-29

NHS pages on deep vein thrombosis, headaches, back pain, ectopic pregnancy, eye injuries, red eye, sore throat, anaphylaxis, sepsis, appendicitis, knee pain, hip pain and stroke. The ectopic pregnancy, anaphylaxis and knee pages are past their own review date.

Still to find: cauda equina (page gone), testicle pain (page gone), heavy bleeding, self-harm, and the separate wrist, finger, ankle, heel and toe pages.

## Done when

- All 28 places can be picked on the body, in the list and by text, at 1440 and 390 px.
- Every emergency rule has a test and a source.
- The test sentences show no missed red flag for words the keyword reader is meant to know.
- All existing tests pass, and no existing place gives a less urgent result than before.

## Boundaries

- Non-goal: children, pregnancy care, and medicine advice. Pregnancy is only a symptom tag that can raise the level.
- Non-goal: a female 3D body. The open data has one adult male body, and the app keeps saying so.
- Non-goal: detailed genital anatomy in 3D. The groin is a place on a plain outer body.
- Non-goal: choosing or switching on an AI model.
- Non-goal: public launch.

## Notes

- Assumption: Built on a new branch `full-body` from `plain-language-symptoms`, because both change the same files.
- Assumption: The 3D files stay under about 6 MB in all (3.7 MB today).
- Open question: Does the owner approve the screens and the 28 places?
- Open question: Does the owner approve rules that count anywhere? They also raise some results in the 9 existing places.
- Open question: Who is the clinician that reviews the rules? Needed before anyone else uses the app.
