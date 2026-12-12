# Known bugs

Unrelated problems found while working. Each one says what it is, where it is,
and how to see it.

## 1. The empty-notes test asks for a button that does not exist

- **What:** `tools/verify-mobile-fixes.mjs` expects the empty Notes list to
  offer a "Create space" button. The empty state offers **New note** and
  **New folder** only.
- **Where:** `js/features/notes.js`, empty space state; assertion in
  `tools/verify-mobile-fixes.mjs`.
- **How to reproduce:** `node tools/verify-mobile-fixes.mjs` → 15/16 checks,
  the failure is `empty notes offers Create space: false`.
- **Status:** pre-existing. Not touched by this pass.

## 2. `tools/verify-routine-journal.mjs` cannot start

- **What:** the file imports Playwright in a way that needs a package name that
  is not installed in this workspace, so Node stops with
  `ERR_MODULE_NOT_FOUND` before any check runs.
- **Where:** `tools/verify-routine-journal.mjs`.
- **How to reproduce:** `node tools/verify-routine-journal.mjs`.
- **Status:** environment problem, not an app bug. The same behaviour is covered
  by `tools/verify-fix-pass.mjs` (journal counts for its day, streak follows).

## 3. Old habit ticks written before the week toggle

- **What:** challenges created before the "Separate challenge to weeks" toggle
  keep their old tick keys (`week:habit:weekday`). Those ticks still count when
  the challenge now runs as one task list, but unticking one of them from an
  unsplit grid writes a new date-keyed tick instead of clearing the old key, so
  the row can stay ticked for that weekday until the week changes.
- **Where:** `js/core/scoring.js` (`habitTicked`), habit tracker cell click in
  `js/features/challenges.js`.
- **How to reproduce:** open a pre-toggle challenge that has ticks, switch it to
  one task list, untick a ticked cell.
- **Status:** cosmetic, no hours are double counted; new challenges always use
  date keys.
