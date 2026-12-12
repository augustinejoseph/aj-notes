# Notes section

## Purpose and screen structure

Notes is the home route `/`. It combines search, folder filtering and a grid of note cards. Selecting a card opens `/notes/[id]` as a full writing surface; the home list is hidden while editing. Use the back button to return to the current Notes list. Settings lives at `/settings`; summary preferences are account data, not note content.

The shared header contains the menu, section name, sync and AJ app switcher. Notes, Expenses and Loans appear in the section switch. A floating add button opens a new blank editor. Notes→Expenses is a deliberate left swipe on the home screen; Expenses→Notes is a right swipe. Swiping does not navigate while typing or inside a dialog/table.

## Creation and content rules

A new note begins as an in-memory draft with an ID and the currently selected folder. Opening the editor does **not** create a database or outbox entry. Returning to the list without content discards the blank draft.

Content becomes saveable when it contains any of:

- A non-whitespace title, including a title-only note.
- Non-whitespace body text, including supported table/list content.
- Mermaid source text.
- A populated image block, including an image-only note.

Whitespace, empty paragraphs, an empty image placeholder and a folder selection alone do not make a new note saveable. Once the first content is entered, normal local autosaving starts. Clearing an existing saved note retains that note rather than deleting it. Deletion remains an explicit confirmed action. Summarize is disabled for an unsaved draft.

An explicit title is limited to 500 characters. Otherwise the displayed title comes from the first 80 normalized characters of extracted body text; the fallback is “Untitled”. Automatic titles do not insert a title into the document. The card excerpt is derived from plain text and visually limited to four lines.

## Folders and search

The home dropdown starts with the teal **＋ Add folder** action, followed by All folders, Unfiled and saved folders. Creating a folder through this action selects it after saving. Cancelling creation leaves the filter unchanged.

Search matches the title and extracted body text, case insensitively, within the chosen folder filter. Unfiled includes notes with no folder and notes whose folder is no longer available. The drawer contains a flat folder list; it does not expand individual notes. Card and editor folder actions move a note without changing its content. Folder naming uses the shared input dialog, trims text and limits names to 200 characters.

Folder removal and associated-note handling are part of existing data behavior; do not add an unconfirmed destructive shortcut. The repository's existing folder conflict/deletion rules and confirmations remain authoritative.

## Writing tools

`components/editor.tsx` configures BlockNote with paragraphs, headings, bullet/number/check lists, toggles, quotes, code blocks, tables, images and a custom Mermaid block. Audio, video and general-file blocks are not enabled. Native library toolbars/side menus are replaced by the app's compact bottom toolbar and selected slash-command UI.

Tools include undo/redo, text/block style, font size, bold/italic/underline and other existing text styling, color, lists and alignment. Size choices are 12–32px from the fixed list in the design document. Toolbar popups should stay near the selected control and remain usable on narrow screens and with a virtual keyboard.

Image upload/import persists local attachments and portable `/api/images/[uuid]` references. The URL Embed flow imports supported public HTTPS images rather than saving a remote URL in the note. Rich HTML paste imports images and retains supported text; unavailable images become an explanatory placeholder. Static images above 1MB are compressed with a 2560px maximum edge; GIFs preserve animation and must fit the stored limit. See root README for exact upload/storage limits and security rules. SVG file uploads are excluded.

Mermaid source stays editable in a labeled text area. The preview is an isolated SVG image document, not executable inline application markup. Source text counts as note content and can be included in an AI summary.

## Summaries

Summarize is an explicit online action. It waits for source sync, extracts supported text and Mermaid source, and sends that text to OpenRouter using the saved model/instructions. Images are excluded. The current summary is editable; older generations remain selectable read-only history and can be explicitly deleted after confirmation.

Each generation stores its source snapshot/revision, model, instructions and creation time. Editing the source makes the summary outdated. Regeneration preserves the outgoing summary. Failures retain the original note and existing summaries. Notes exceeding the configured extracted-text limit are rejected rather than silently truncated.

## Persistence and conflicts

Notes use owner-scoped IndexedDB records, a coalesced mutation outbox, image storage and the server `notes`, `folders`, `summaries`, `settings` and `images` tables. Sync uploads local changes, then pulls incremental changes; it runs on startup, focus, reconnect and a 20-second interval. Images upload before document references.

A local reload started before a newer edit must not replace that optimistic edit. `Workspace.reload` checks the pending-write reference before replacing editor data. Preserve this guard when changing autosave or refresh behavior.

Conflicting live-note edits retain the note ID and keep displaced content under saved versions for review/restoration. Folder and summary conflicts can create labeled conflict copies. There is no automatic semantic merge. Receipts support retries without replaying the same accepted mutation. Sign-out clears local private copies and warns about unresolved/unsynced data.

## Components and visual requirements

Use the shared shell, dropdown and dialogs. Note cards are white, thin-bordered, 12px rounded, at least 190px high, with a 15px semibold title, 13px excerpt and 11px folder footer. Reserve the footer for move controls. The editor uses a sticky 64px header, 22px title (18px on phone), a three-dot actions menu beside the folder button and a centered writing measure up to 1050px. Use the bottom toolbar rather than introducing a second floating formatting system.

## Checks

Run `npm run typecheck`, relevant model tests and `node scripts/browser-check.cjs` with the documented Playwright environment. `scripts/loans-browser-check.cjs` additionally checks blank/title-only notes, the first folder action and section swipes. Validate whitespace-only drafts, image-only notes, cleared saved notes, interrupted saves, offline reload, summary errors, lost responses, edits during sync, conflict restoration and confirmation cancellation.

## Protection and recovery

The editor three-dot menu contains View summary/View original, Summarize, Edit history, Lock/Unlock and Delete. Locked notes remain editable and sync their lock; deletion requires a separate unlock. Folder deletion is rejected if any live child is locked.

Delete moves notes to Trash in the navigation drawer. Trash restoration retains the note identity, body, summaries and edit history, and uses Unfiled when its folder no longer exists. Previously erased tombstone content cannot be recovered.

Leaving a changed note (including navigating back or closing the tab) checkpoints its current full document as an immutable `note_versions` record. Autosaves and server sync do not create versions. A durable dirty marker finishes interrupted tab-close checkpoints on reopening. Edit history previews full documents and restores a version from a previous writing session. Versions begin with this update and have no automatic expiry. Apply `npm run db:migrate` to create the history table before running the updated app.
