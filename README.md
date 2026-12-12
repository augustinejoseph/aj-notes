# AJ Notes

Private, offline-capable notes and personal money tracking for AJ Series. Next.js / React / BlockNote / Auth.js / Drizzle / PostgreSQL. A separate application and database; Journal and Health data are not shared.

## Development

Use Node 24. Run `npm ci`, copy `.env.sample` to `.env`, and fill the string values in `APP_CONFIG`. Generate a unique `AUTH_SECRET` with `openssl rand -base64 32`. Set `ALLOWED_EMAIL` to your Google account. Register `http://localhost:3003/api/auth/callback/google` on your Google OAuth client. No demo login bypass is provided.

Create an empty PostgreSQL database named `aj_notes_local`, set its local connection URL, run `npm run db:migrate`, then `npm run dev`. The app opens on http://localhost:3003. Migrations have an advisory lock and checksum ledger; they never replace another app's database. Runtime access uses postgres-js; `lib/schema.ts` defines the corresponding Drizzle tables.

`APP_CONFIG` is a server-only JSON object of strings, matching Journal. Hosting-provided `APP_CONFIG` takes precedence over the local file. Do not put secrets in `NEXT_PUBLIC_` variables. Settings persist the OpenRouter model and summary instructions, never the API key.

## Existing AJ Docker environment

1. Configure `aj-notes/.env` with its Google and OpenRouter settings.
2. From `aj-app-launcher`, run `node scripts/prepare-local-docker.mjs <owner-email>`. This prepares ignored `.local/notes.env` with the independent local database and port 3003. It does not create databases or alter source environment files.
3. Create `aj_notes_local` on the existing PostgreSQL container using your database administrator. Leave Health and Journal databases and volumes intact.
4. Run `docker compose -f compose.local.yaml --profile notes build notes`.
5. Run `docker compose -f compose.local.yaml --profile notes run --rm notes npm run db:migrate`.
6. Run `docker compose -f compose.local.yaml --profile notes up -d notes`. Recreate the launcher after registry environment changes.

The optional `notes` profile keeps existing Docker startup working before Notes credentials are configured. Docker is local-only. Never remove database volumes to repair app dependencies.

## Editing and offline behavior

Use slash commands or the toolbar for headings, lists, checklists, tables, quotes, code, images, and Mermaid. Image uploads up to 25 MB are accepted. Static images over 1 MB are compressed in the browser, with a maximum 2560-pixel edge, before local storage and upload; stored attachments stay within 4 MB. Smaller images are kept unchanged. GIFs retain animation and must fit within 4 MB. Rich document JSON is limited to 800 KB per original or summary; image bytes do not count toward that limit. Incremental sync responses are paginated by byte size as well as record count. SVG uploads are excluded; Mermaid renders into isolated image documents. The image Embed tab imports public HTTPS image URLs into local attachments, so embedded images sync and reopen offline. The authenticated importer avoids browser CORS restrictions, restricts requests to public addresses, and revalidates redirects. Mixed HTML paste uses the same import/compression path; unavailable images become an upload instruction. Sources requiring sign-in or blocking downloads must be uploaded instead.

Edits and images are persisted to owner-scoped IndexedDB before network writes. A public shell and assets are cached by the service worker. Notes, summary history, and images download automatically; offline availability is reported only after sync finishes. Browser storage can be refused or evicted. Complete the first online sign-in and sync before relying on offline access. Use current browsers supporting Web Locks and IndexedDB.

Sync runs on opening, focus, reconnect, and every 20 seconds while open. It uploads images first, then an ordered, coalesced mutation outbox, and pulls incremental changes. Mutation receipts protect retries. Server transactions serialize by owner, avoiding cursor gaps from out-of-order commits. Conflicting edits to live notes keep the same ID: the last synced edit is shown, and displaced content is available under “Saved versions from other devices” for review and restoration. Existing conflict copies remain available. Folder and summary conflicts create a labeled copy; an edit-versus-delete conflict preserves the newer server content in a copy before deletion. Compare copies and keep or delete them explicitly. There is no automatic merge or real-time collaboration.

Explicit sign-out clears local private data, local images, and app caches. Unsynced changes trigger a warning. Session expiry stops sync until sign-in; previously downloaded data remains accessible offline on that device.

## AI and summary history

Summarize waits for source sync and sends only written content and Mermaid source to OpenRouter. Images are excluded. Each generation saves its source snapshot, revision, model, and instructions. The default is an overview plus key bullets in the source language. The latest summary is editable; previous versions are read-only and individually deletable after confirmation. Regeneration retains outgoing edits. Changes to the source show an outdated indicator. Errors retain all existing content. Generation is explicit and requires connectivity. Notes above 120,000 extracted characters must be shortened before summarizing.

## Deployment and operations

Deploy this folder as a separate Vercel project. Provision a dedicated Neon database, configure server `APP_CONFIG`, set `AUTH_URL` to the actual HTTPS origin, register its Google callback, and run migrations against that database before starting the app. Set `NEXT_PUBLIC_AJ_REGISTRY_URL` at build time to the AJ launcher's `/apps.json` endpoint. Allow a 60-second server function duration; AI fetches time out at 45 seconds.

The production registry template includes Notes with `url: null` and `status: unverified`. Update the actual launcher registry only after testing the real deployment. No remote repository, production service, domain, OAuth client, or paid AI resource is provisioned by this source.

Back up the entire Notes PostgreSQL database, including image bytes, with `pg_dump`; verify restoration into a separate database before trusting a backup. No scheduled cleanup is included. Tombstones, receipts, source snapshots, and unreferenced images are retained to protect stale clients; account for their database size. Never log note bodies, prompts, credentials, or AI response bodies. Provider failures surface status codes without exposing raw provider errors.

## Checks

Production builds also emit `public/offline-assets.json` so all browser chunks, including lazy Mermaid diagram modules, are downloaded before offline readiness is reported. Run the full `npm run build` command when preparing a production preview.

The lockfile overrides transitive UUID and KaTeX packages to patched versions while retaining the tested editor APIs.

`npm test`, `npm run typecheck`, `npm run build`. See `VALIDATION.md` for device, integration, and offline acceptance checks. No Markdown import/export is included.

The hamburger menu opens Notes, Expenses, Loans, folders, Settings, and sign-out on every screen size. Swipe horizontally on the Notes and Expenses home screens to switch between them. New notes stay unsaved until they contain a title, body text, a diagram, or an image. Existing notes are retained when cleared. Notes combines folders and the note list in one panel; on mobile, use All notes to return from the editor.

Folder management uses custom dialogs for naming folders and notes. The home folder dropdown starts with a colored “＋ Add folder” action. Select a folder to filter the note list. Drag notes from the list onto another folder or Unfiled; use a note’s Add to folder button or the editor’s folder selector when preferred. Deleting a folder keeps its notes in Unfiled by default. Select “Also delete notes in this folder and their summaries” in the confirmation dialog to remove its contents too. These choices work offline and sync when reconnected.

## Expenses

Expenses tracks money owed to you and money you owe in INR. Creating an entry records an initial transfer that has already happened. Select a saved person or add one, enter the amount and reason, and optionally set a due date. Transaction dates default to the device’s local date. Summary cards show outstanding and overdue amounts in each direction; person balances stay separate instead of offsetting debts.

Record partial repayments until an entry is Repaid, then close it manually. Corrections, repayment voids, entry voids, and closure remain in its event history. Voiding a repayment or increasing the amount reopens a closed entry if money becomes outstanding. Voided entries are excluded from totals; Closed and Voided entries remain available through the status filter.

People, initial expenses, and expense events are immutable owner-scoped records. Money uses integer paise. Each event references its predecessor, and server transactions serialize per owner. A stale event is rejected rather than overwriting financial history. Rejected changes stay on the originating device under Changes needing review, are excluded from totals, and can be inspected before recording a corrected change. Dismissing a notice retains its local proposal until sign-out clears device data. Review unresolved changes before signing out.

Apply `npm run db:migrate` before starting this version against an existing database. The ordered migration runner preserves the initial migration checksum and adds the expense tables through `0001_expenses.sql`. No existing notes are rewritten.

Expense browser acceptance checks: with the production preview running, use Node 24 and run `node scripts/expenses-browser-check.cjs`. It accepts the same `PLAYWRIGHT_MODULE` and `NOTES_PREVIEW_URL` settings as the Notes browser suite. Tests use browser-only API fixtures, not real account or payment data.

## Loans

Loans tracks single and shared INR loans with a separate loan-person list. Enter a name, type, lender, fixed/floating rate, principal, first EMI month and tenure. Choose calculated EMI or enter the lender’s EMI, then assign borrower shares as percentages totaling 100% or rupee amounts totaling the principal. For existing loans, enter the original loan details and full payment/rate history from the first EMI month.

Record each person’s contribution against its EMI month and principal prepayments against their actual payment month. Floating loans support manual effective-month rate adjustments and optional reference repo rates; enter the applied lender rate rather than assuming a repo change is passed through automatically. History retains payments, rate adjustments and corrections. Void a mistaken payment/rate event with a reason, then add the replacement. Loan settings select whether prepayments keep EMI and reduce tenure, or recalculate EMI over the remaining original tenure. Settings recalculate the projection from the original history; actual contributions are unchanged.

The monthly estimate charges interest on opening principal, allocates EMI contributions to accrued interest before principal, and applies principal prepayments after monthly interest. Unpaid interest carries forward without compounding. It excludes daily interest, fees and late penalties; compare with the lender’s statement for exact figures. Current-month interest is included. Forecasts assume the future EMI is fully paid, use the latest entered rates and show remaining interest and estimated payoff. Monetary amounts are stored as integer paise.

Run `npm run db:migrate` before deploying this version to add `0002_loans.sql`. Loan people, loans and events have their own owner-scoped tables and participate in the existing offline sync. No live database migration is performed by the browser. Stale concurrent events are rejected for review rather than overwriting history.

Run `node scripts/loans-browser-check.cjs` against the production preview with the same Playwright settings as the other browser checks. Unit tests cover EMI, custom shares, interest/principal allocation, partial payments, prepayments, rate changes and corrections. The isolated PostgreSQL tests cover loan sync, idempotent retries, concurrent event rejection and owner/person separation.

## Agent documentation and local loan examples

See [agent-artifacts/README.md](agent-artifacts/README.md) for detailed Notes, Expenses and Loans behavior, the implemented design system (fonts, sizes, colors, spacing and components), and a sample-data inventory.

Run `npm run db:seed:loans` with Node 24+ to add seven clearly labeled fictional loans and full histories to the configured local `aj_notes_local` account. The command preserves existing rows, writes normal sync changes, and is safe to rerun without duplicates. It refuses remote hosts and other database names. See [the sample-loan guide](agent-artifacts/sample-loans.md) for coverage, snapshot dates and expected totals.

## Note protection and recovery

Use the three-dot menu beside the editor folder button for Lock/Unlock, Delete, Edit history and summary actions. Locking prevents deletion and leaves editing enabled. Unlock every note before deleting its folder. Delete moves notes to Trash in the navigation drawer; Restore brings back their content and summaries. Edit history previews and restores saved text, blocks and table rows from previous writing sessions. History starts with this update; previously erased content cannot be recovered.

Run `npm run db:migrate` before starting this version to apply `0003_note_versions.sql`. Versions are created when leaving a changed note, including navigating back or closing the tab, and sync separately with no automatic expiry. Typing and autosync do not create versions. Interrupted tab-close checkpoints finish on reopening. Run `node scripts/recovery-browser-check.cjs` against the production preview with the same Playwright environment as the other browser checks.
