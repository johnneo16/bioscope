---
title: 'Login, onboarding and encrypted profile'
type: feature
ticket: '1'
created: '2026-12-29'
status: built
route: full
risk: high
context: ['_bmad-output/epic-health-profile/epic-health-profile.md', '_bmad-output/epic-health-profile/design/health-profile-screens.png', 'CLAUDE.md']
---

**Traces:** REQ-01 to 06, 09 to 12, INV-1, 3, 4, 5. The owner approved the redrawn screens and the `cryptography` package on 2026-12-29.

## Decisions

- A random data key encrypts the profile (AES-256-GCM). The password and the recovery code each wrap that key (scrypt).
- The page keeps its login token in memory only, so a reload locks the profile. No cookie: cookies are shared by every program on localhost.
- Profile addresses answer only on localhost.
- The profile name is readable in the file header, so a login can find its file. Everything else is encrypted.
- Answers save as the person goes (REQ-05). "Check and save" marks the profile as finished (REQ-12).
- A save names the revision it was based on, so two windows cannot silently overwrite each other.
- An emergency result always takes the screen back from the profile.

## Not in this story

Topics ("Worth raising with a doctor"), the profile in results and the brief (story 2), tracking, files.
