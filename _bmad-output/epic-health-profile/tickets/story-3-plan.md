---
type: story
title: "Tracking: symptoms, measurements and medicines over time"
status: built
covers: [REQ-13, REQ-14, REQ-15]
---

# Tracking: symptoms, measurements and medicines over time

The owner approved `design/tracking-screens.png` on 2026-12-29.

## Decisions

- The history is part of the encrypted profile file. Each change is one request on the newest file, so two windows cannot undo each other.
- The server runs the rules again when a check is saved. An unfinished check is refused.
- Past results have their own words. "Today" on an old check would read as advice for now.
- Changing the choices after saving offers to update the same check instead of making a second one.
- Blood sugar has two units. The person chooses, and they get separate charts.
- The charts share one time axis. One bar is one blood pressure reading.
- A medicine removed in the answers counts as stopped with an unknown date. One typed and removed on the same day is dropped.
- Stopping the last medicine leaves the question open. It does not become "I take no medicines".
- The phone menu uses shorter names: Topics, Symptoms, Readings, Medicines, Answers.

## Differences from the drawing

- Nothing is chosen under "Is it still there?" until the person says so.
- "3 months, 1 year, All" appears once there is an older reading.
- On a phone, places below the waist are in the list but not on the small body.

## Open

- No warning about a dangerous reading. That needs rules from a clinician and the owner's approval.
- A weight reading does not change the weight in the answers.
- A profile saved by this version cannot be opened by an older version of the app.
