---
title: 'Plain-language symptoms, stage 2: notice, questions and messages'
type: feature
created: '2026-12-29'
status: built
context: ['CLAUDE.md', '_bmad-output/plan-plain-language-symptoms.md', '_bmad-output/design/ai-reading-screens.png']
---

Built to `design/ai-reading-screens.png` while the owner was away. The owner has not yet confirmed the design; nothing is merged or switched on.

## Differs from the picture

- "Seek medical care today" stays visible when an answer could make it an emergency, with a warning line. Only routine and "within days" are hidden.
- The place question also appears, without a suggestion, when symptoms were read but no place was.
- "Not finished" also covers a text that was not understood, or that never reached the server. The second applies to keyword mode too, where the old calm result used to stay on screen.
- "Not checked" can be removed. The pre-visit brief lists open and unchecked items.
- On phones, "Show the question" jumps to the question.

## Checked

Every state at 1440 and 390 px against the real reader code with simulated replies: nothing sent before agreeing, after declining or after turning off. No real API call was made.
