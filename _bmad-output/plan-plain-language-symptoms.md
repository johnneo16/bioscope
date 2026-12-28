# Plan: describe pain in your own words

Status: draft, waiting for approval. Nothing here is built. Prices and policies checked 2026-12-29.

## Problem

The text box matches fixed keywords. Run through today's parser and rules:

| Typed | Result today | Problem |
|---|---|---|
| "tummy cramps, been throwing up what looks like coffee grounds" | routine | possible blood is missed |
| "it feels like an elephant is sitting on my chest and my left arm has gone heavy" | urgent | spread to the arm is missed; tight + spreading is an emergency in the rules |
| "my dad had a heart attack with sweating last year, I just have a sore stomach" | Heart, emergency | someone else's symptoms are used |
| "when I go to the loo it stings and my side is killing me" | nothing | not understood |
| "mujhe seene mein dard hai aur saans nahi aa rahi" | nothing | not understood |

## What changes

1. A language model turns the text into the app's existing tags: region, sensations, associated symptoms, onset, duration, and what the person said they do not have.
2. The fixed rules still decide urgency. The model never sees or returns a level, a condition or advice.
3. The app shows what it understood, and the person can correct it before relying on it.

Not included: chat, follow-up questions, voice, new symptoms or rules, saved history.

## When the model is unsure or unavailable

- **Unsure about a tag:** shown as an unselected "Did you mean...?" choice.
- **Keywords find something the model did not:** shown the same way, never dropped silently.
- **Part of the text fits no tag:** the app says which part it could not use, and that the result does not cover it.
- **Slow (over 6 seconds), offline, declined or invalid answer:** today's keyword matching runs instead, with a visible note. The symptom buttons always work.
- **Nothing understood:** no "no red flag" result is shown for that text.

## Privacy

- Off until the person agrees to a short notice: the text goes to Anthropic, an AI service. Saying no keeps keyword matching.
- Only the typed text is sent, from our server. No account, name or location is added. The box asks people to leave out names.
- BioScope does not save or log the text.
- Anthropic's documentation says API content is not used for training without permission. Its general policy is deletion within 30 days; flagged content can be kept up to 2 years. The notice should assume 30 days.

## Model and cost

Estimate per description: 1,500 tokens in, 500 out. To be measured.

| Model | Per description | Per 1,000 |
|---|---|---|
| Claude Opus 5.5 | about $0.016 | about $16 |
| Claude Haiku 5.5 | about $0.0004 | about $0.40 |

Test both on the same sentences and use Haiku only if it misses no red-flag symptom that Opus catches. Opus 5.6 costs the same as 5.5 but requires 30-day storage, so it is not proposed.

Testing should cost about $3 (60 sentences, 3 runs, both models). Add a daily request limit and a spending limit on the account.

## Done when

- 60 written test sentences (slang, spelling mistakes, Hindi in Latin letters, "I don't have...", other people's symptoms) have agreed answers.
- No red-flag symptom in them is silently missed in any of 3 runs. At least 95% of all tags are right.
- Tests prove the fallback works for each failure above, and that instructions typed into the box cannot change the urgency rules.
- Existing tests and the build pass; checked at 1440 px and 390 px.

## Build order

1. Test sentences and the measuring script.
2. Model reader with keyword fallback, on the server.
3. Notice, "Did you mean...?" choices and messages. Screen design is approved before it is built.

## Before anyone else uses it

- **Anthropic's usage policy** lists interpreting a person's symptoms to triage as high-risk medical use, which requires a qualified person to review each recommendation and telling people AI is involved. Our fixed rules make the recommendation, so this may not apply, but the policy does not address that case. Get an answer from Anthropic in writing first.
- A clinician reviews the rules and the test answers.
- Check the health-privacy law where it launches.
