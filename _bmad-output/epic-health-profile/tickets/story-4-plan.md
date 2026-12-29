---
type: story
title: "Reports and files: stored, not interpreted"
status: built
covers: [REQ-16]
---

# Reports and files: stored, not interpreted

On 2026-12-29 the owner asked for this step without separate approvals, so there is no drawing. `design/reports-screens.png` shows the built screens.

## Decisions

- One encrypted file per report, so opening a profile stays fast. The profile file holds the name, kind, date, type and size.
- A report is tied to its profile and its place. A changed or swapped file is refused, not shown.
- PDF, JPEG, PNG, WebP and HEIC, recognised by the first bytes. 25 MB each, 500 MB and 500 files in all.
- The file is written before the list, and removed after it. Leftovers of an interrupted save are cleared at the next unlock, once they are an hour old.
- "Save copies of all files" fails if one file is damaged. A copy that silently misses a file would be trusted as complete.
- The PDF viewer hides the browser's own bar, because Chrome offers an upload to Google Drive there.
- Only the name of a report can go into the brief.

## Known limits

- HEIC photos open only in browsers that support them, such as Safari. Others offer a copy instead.
- The 15 minute lock does not see scrolling inside a PDF, so a long read can end in a lock.
- While a file is open, the browser itself may keep a temporary copy.
- A profile saved by this version cannot be opened by an older version of the app.
