---
type: epic
title: "People keep a private health profile on this Mac"
sources: ['CLAUDE.md', 'README.md']
companions: ['_bmad-output/epic-health-profile/design/health-profile-screens.png']
refined: false
risk: high
---

# People keep a private health profile on this Mac

## Description

Each person makes a login, answers a short onboarding, and gets a health profile. The answers become **health points**: single facts such as "Has diabetes" or "Takes a blood thinner". A local database links health points and symptoms to health topics worth raising with a doctor. Nothing goes online and no paid AI is used.

## Outcome

A person can finish onboarding in about three minutes, see which topics to raise with a doctor and why, and take them to a visit in the brief.

## Invariants

- **INV-1 — No diagnosis:** The app shall list topics to raise, with the health points behind each, and never say that a person has or probably has one.
- **INV-2 — Search finds, rules decide:** Vector search shall only find candidate topics. A topic is shown only when a fixed, sourced condition on the health points is met.
- **INV-3 — Never calmer:** A profile shall never lower an urgency level, and a missing answer shall never read as "no".
- **INV-4 — Private:** Profiles shall be stored encrypted, one key per person, and never logged or sent anywhere.
- **INV-5 — Optional:** Every health question can be skipped, and the app works without a login.

## Requirements

- **REQ-01 — Login:** The app shall let several people on one Mac each have a name and a password.
- **REQ-02 — Recovery:** WHEN a profile is made, the app shall show a recovery code once and say that without the password or code the data cannot be opened.
- **REQ-03 — Lock:** WHEN 15 minutes pass without use, the app shall lock and clear the profile from the page.
- **REQ-04 — Onboarding:** The app shall ask, one screen at a time: about you, conditions and family, medicines and allergies, lifestyle. Each question says why it is asked.
- **REQ-05 — Resume:** IF onboarding is left early, THEN the app shall keep the answers and continue later.
- **REQ-06 — Health points:** The app shall turn answers into dated points that the person can see, correct and delete.
- **REQ-07 — Topics:** The app shall show matching topics with the points behind them, a question to ask, who to see and the source.
- **REQ-08 — With symptoms:** WHEN a symptom is checked, the app shall add the relevant points to the result and the brief, if the person agrees.
- **REQ-09 — Leave:** The app shall export a profile as a file and delete it completely.
- **REQ-10 — Adults:** The app shall accept only people aged 18 or over.

- **REQ-13 — Symptom history:** WHEN a check is finished, the app shall offer to save it, and save only on a click.
- **REQ-14 — Measurements:** The app shall show readings as charts, without judging them.
- **REQ-15 — Medicines over time:** The app shall keep dose changes and stops with their dates, and correct a mistake without keeping it as a change.
- **REQ-16 — Reports:** The app shall keep PDFs and photos encrypted, show them, and delete them completely, without reading or explaining what is in them.
- **REQ-11 — Body:** WHEN an answer belongs to a place on the body, the app shall light that place. Facts with no single place, such as high blood pressure, are listed as "Affects the whole body" and never drawn on an organ.
- **REQ-12 — Check and save:** The app shall show all answers for correction before they are saved.

## Screen decisions (second opinion, 2026-12-29)

- The 3D body stays on screen on a computer in every step. On phones it shows where it helps.
- Long choices are rows with checkboxes, short ones are a single switch row. Topics are a plain list, not cards.
- The recovery code has its own screen and must be confirmed.
- Delete and export sit in Settings, away from the main button.
- Topic texts in the drawings are examples. Each needs a source that was read before it is built.

## Stories

1. **Login, onboarding and encrypted profile** (REQ-01 to 06, 09, 10)
2. **Topics database, and the profile in results and the brief** (REQ-07, 08)
3. **Tracking:** symptom history, measurements as charts, medicines over time (REQ-13 to 15)
4. **Reports and files:** stored, not interpreted (REQ-16)

## How it is stored

- One encrypted file per person, outside the project folder, so it can never reach GitHub.
- Password to key: scrypt, already in Python. Encryption: AES-256-GCM from the `cryptography` package, which must be installed.
- Health topics are documents in the same local vector store as the phrase search. They hold no personal data.

## Boundaries

- Non-goal: children, pregnancy care, medicine advice or medicine interactions.
- Non-goal: online accounts, sync, or an AI service. The storage and topic lookup sit behind one interface each, so both can be replaced later.
- Non-goal: public launch. That needs a clinician and checks of health-privacy and medical-device law.

## Notes

- CLAUDE.md says never to save what people type. This epic changes that only for answers a logged-in person chooses to save. Free text stays unsaved.
- The measurement rule agreed earlier stays: no automatic judgement of readings.
- The owner approved the redrawn screens and the `cryptography` package on 2026-12-29.
