# Acceptance checks

Automated checks cover document validation, summary text extraction, mutation conflicts, authenticated API boundaries, sync retry behavior, and PostgreSQL transactions where a test database is supplied.

Live integration requires owner credentials and an isolated test database. Do not use production notes as fixtures.

- Sign in as the verified owner; reject other accounts and unverified email. Check signed-out API/image access and cross-origin write rejection.
- Create folders and notes, rename/move/search them, and delete a populated folder. Verify notes move to Unfiled.
- Exercise slash commands, drag handles, formatting, code, tables, checklists, image upload/drop, and Mermaid preview/error handling. Paste a representative article with interleaved images; inspect ordering and unavailable-image placeholders.
- Finish automatic download, close the app, disable networking, and reopen. View every note and image, create/edit/delete notes, add images, and edit summaries. Reconnect and verify another device gets the same result.
- Edit one note independently on two offline devices. Verify both versions survive reconnect under one note ID, with the displaced edit in Saved versions. Restore a version and verify the replaced content remains saved. Repeat with summary edits and edit-versus-delete. For summary and edit-versus-delete conflicts, resolve conflict copies through comparison and explicit deletion.
- Interrupt an upload or lose a sync response. Retry and verify no duplicated images, mutations, or summary generations. Exercise two tabs and verify outbox serialization.
- Generate an AI summary, edit it, regenerate, inspect history and saved source, and delete individual versions with confirmation. Verify outdated status after source edits. Fail AI with an invalid model or exhausted credits and verify content remains intact.
- Expire the auth session during offline work, reconnect, sign in again, and verify queued edits survive. Explicitly sign out and verify another tab and offline reopening no longer expose cached notes.
- Simulate IndexedDB quota/write failure. Verify pending errors are visible and offline readiness is not claimed. Test mobile layouts, tab/keyboard navigation, dialogs, screen-reader labels, and a physical device.

Record live Google, Neon, OpenRouter, and physical-device results separately from build/unit-test results.

## Automated integration and browser commands

The PostgreSQL integration suite runs only with `NOTES_TEST_DATABASE_URL=postgres://postgres:<test-password>@127.0.0.1:5544/aj_notes_test npm test`; it refuses other hosts, ports, and database names. Use a temporary PostgreSQL container, apply migrations to that empty database, and stop the container after testing.

For browser tests, install Playwright in your test tooling, start the production app on port 3003 after `npm run build`, then run `node scripts/browser-check.cjs`. `PLAYWRIGHT_MODULE` can point to an existing Playwright module and `NOTES_PREVIEW_URL` can override the local origin. Chrome must be installed. The script uses browser-only API fixtures and tests real editor, IndexedDB, service-worker, offline image/diagram, retry, in-flight-edit, Settings, and responsive behaviors; it does not validate Google or OpenRouter credentials.

## Verified on 2026-11-12

- Production build and TypeScript checks passed, including the offline asset manifest.
- All 23 Notes tests passed against an isolated PostgreSQL container; all 9 launcher registry tests passed. The temporary test database was stopped and removed after validation.
- Chrome browser checks passed against the production build with the real document validator and browser-only API fixtures: rich editing, mixed text/image paste, Mermaid rendered after offline reopening, manual summary edits, Settings, lost-response idempotency for both note saves and AI generations, durable typing during an in-flight sync, and mobile overflow checks.
- Dependency installation audit reported zero vulnerabilities after patched transitive UUID and KaTeX overrides.
- Docker Compose configuration was validated with a temporary empty Notes environment override; real Notes credentials have not been supplied.
- Live Google OAuth, Neon, OpenRouter, Vercel deployment, and physical-device tests remain unverified.

## Workspace refresh verified on 2026-11-13

- TypeScript, formatting, and production build passed, including the offline asset manifest.
- 12 unit/API tests passed; 11 PostgreSQL integration tests were skipped without an isolated test database.
- Chrome acceptance checks passed against the production build with browser-only API fixtures: editing, images, diagrams, summaries, offline reopening, retry and in-flight edits, Settings, and mobile overflow.
- Added browser checks passed for named folder creation, canceled creation, canceled logout, canceled note deletion, and confirmed deletion from the note list. Desktop and mobile screenshots were inspected.
- Live authentication, hosted services, and physical devices were not exercised.

## Routed workspace follow-up verified on 2026-11-13

- Notes use `/notes/[id]`; Settings uses `/settings`. Chrome checks cover direct reloads, offline reopening, saved preferences, and browser Back/Forward.
- Custom delete/sign-out dialogs were checked for initial Cancel focus, cancellation, Escape dismissal, and confirmed note deletion.
- Header controls and the loaded Apps popup were checked at desktop, tablet, 390px and 320px widths, plus a short viewport. Screenshots were inspected for placement and clipping.
- Production build, TypeScript, formatting, and 12 unit/API tests passed. The 11 PostgreSQL tests remain skipped without an isolated test database.

## Image embedding and compression verified on 2026-11-13

- The Embed tab downloads public HTTPS image URLs into local attachments before updating the document. Mixed HTML paste shares the importer. Empty image blocks resolve without an unhandled error.
- Production Chrome checks passed for invalid-URL feedback, successful URL embedding, a PNG upload over 4 MB compressed to WebP under 1 MB, syncing, and decoded images after offline reload. The existing editing, summaries, settings, routes, dialogs, and responsive checks also passed.
- A real public HTTPS image download passed through the DNS-pinned importer, independently of browser fixtures.
- 30 unit/API tests passed, including image validation/compression, authenticated import boundaries, blocked network destinations, redirect revalidation, and bounded response streams. The 11 database integration tests remain skipped without an isolated test database.
- Production build, TypeScript, and formatting checks passed. Live owner authentication, hosted database writes, and physical-device behavior were not exercised.

## Conflict version preservation verified on 2026-11-13

- Concurrent edits to a live note retain one note ID. The last synced edit is visible; displaced content is saved inside the note and can be reviewed and restored. Existing conflict copies and edit-versus-delete recovery behavior remain unchanged.
- All 44 tests passed, including 12 PostgreSQL integration tests against a disposable local database. Checks include concurrent saves, idempotent retries, retained server-owned history, and restoration that preserves replaced content.
- Production Chrome acceptance checks passed, including a simulated second-device edit, unchanged note count, saved-version restoration, and reload persistence. Existing offline, retry, in-flight typing, images, summaries, Settings, routing, responsive layout, and confirmation checks also passed.
- Formatting, TypeScript, production build, offline asset generation, and diff whitespace checks passed. Saved history is excluded from edit uploads to avoid inflating request sizes.
- Hosted authentication/services and physical devices were not exercised.

## Folder management verified on 2026-11-13

- New folders and notes use custom naming dialogs; folder renaming uses the same dialog. Empty names, Cancel, Escape, initial focus, and note creation in the selected folder were checked in Chrome.
- Folder children expand/collapse. Notes can be dragged from the list into folders, between folders, and to Unfiled. Each list entry also offers Add to folder; the editor folder selector remains available.
- Folder deletion defaults to keeping notes in Unfiled. The confirmation checkbox explicitly deletes contained notes and summaries. Local changes are atomic, survive offline reload, and sync to the server. Pending moves upload before source-folder deletions.
- All 46 tests passed, including 14 PostgreSQL integration tests against an isolated disposable database. Folder tests verify both deletion choices, summaries, stale folder revisions, notes added by another device, unaffected notes outside the folder, change feeds, and idempotent retries.
- Production Chrome checks passed for the new workflows, including offline folder deletion and moving a note out before deleting its source folder. Existing editing, conflict restoration, images, summaries, routing, offline, retry, Settings, and confirmation checks passed too.
- TypeScript, formatting, production build, offline asset generation, and diff whitespace checks passed. Desktop and mobile folder screenshots were inspected; mobile folders use stacked rows to keep names and controls readable.
- Hosted authentication/services and physical-device testing remain unverified.

## Expenses and navigation

- Open the hamburger menu on desktop and mobile. Verify Notes and Expenses navigation, Settings, sign-out, Escape dismissal, outside-click dismissal, focus containment, and focus restoration.
- Create entries in both directions with the same saved person. Check INR formatting, default date, optional due date, direction colors, separate person balances, search, status filters, and overdue amounts.
- Record partial and complete repayments; manually close a repaid entry. Correct details, void a repayment with a reason, and verify a closed entry reopens when its balance becomes positive. Void an entry and inspect its retained history.
- Create entries and repayments offline, reopen `/expenses` offline, reconnect, and verify each event syncs once. Simulate a lost response and a concurrent device repayment; the stale proposal must remain visible for review and must not affect accepted balances.
- Verify rejected changes are excluded from totals, can be reviewed and corrected, and trigger a sign-out data-loss warning until dismissed.
- Run `node scripts/expenses-browser-check.cjs` with the production preview and Playwright environment settings above. The PostgreSQL suite includes real concurrent repayment, receipt retry, immutable record, and ownership checks.

## Loans, empty notes, and navigation (2026-12-12)

- Production build and TypeScript checks pass. The isolated PostgreSQL suite passes all 91 tests, including loan EMI/share validation, partial payments, principal prepayments, floating-rate changes, correction history, immutable records, idempotent retries, concurrent event rejection, and account/person isolation.
- `scripts/loans-browser-check.cjs` passes in Chrome: new blank notes create no saved entry, title-only notes persist, the first folder option creates/selects a folder, primary menu sections precede the flat folder list, loan people stay separate from Expenses, shared EMI contributions/prepayments/rate adjustments/settings produce the expected balances, and loans reopen after sync and offline reload.
- Loan screenshots were inspected at desktop and phone widths; overflow assertions pass at 1440, 768 and 390 pixels. Synthetic horizontal touch events switch Notes and Expenses.
- The Notes browser regression suite passes, including images, diagrams, summaries, offline reopening, lost-response retry, in-flight edits, Settings, conflict restoration, folder actions, confirmation cancellation and note deletion. Local reloads now discard reads started before newer edits so they cannot replace fresh editor content.
- The Expenses browser regression suite passes, including offline repayments/corrections, sync retry, concurrent review, responsive layouts, folder filtering and mobile note navigation.
- Loan figures are monthly estimates. Interest accrues on opening principal, EMI contributions pay interest first, prepayments reduce principal after monthly interest, and unpaid interest carries without compounding. Daily bank interest, fees, and late penalties are excluded. Repo changes require the lender's applied rate and effective EMI month to be entered manually.
- Apply `npm run db:migrate` against the deployment database before starting this version. Only the isolated local test database was migrated during validation.
