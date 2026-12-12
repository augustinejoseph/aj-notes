# AJ Notes agent artifacts

Maintained: 12 December 2026. These documents describe the implemented application and give a direction for future changes. They are repository documentation, not a new UI specification or a promise of features that do not exist.

| Document                            | Use it for                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| [Design system](design-system.md)   | Direction, effective fonts, sizes, colors, spacing, components, responsiveness and accessibility |
| [Notes](notes.md)                   | Creation, empty drafts, folders, editor, images, AI summaries, conflicts and offline behavior    |
| [Expenses](expenses.md)             | INR transfers, people, balances, repayments, corrections, states and validation                  |
| [Loans](loans.md)                   | Borrowers, shares, EMI, monthly accounting, rates, prepayments, history and projections          |
| [Sample loan data](sample-loans.md) | Dataset scenarios, history coverage, local seeding, preservation and verification                |

## Product direction

A private workspace with three primary sections: **Notes → Expenses → Loans**. Keep writing and personal financial tracking in one familiar shell while retaining separate financial models. Expense people and loan people must remain separate lists. Values are owner scoped; naming a borrower does not share the app with that person.

Prioritize a calm writing surface, readable money amounts, explicit actions, understandable history and reliable offline use. Keep implementation details out of normal product flows. State accounting assumptions beside financial estimates. Never present an estimate as a bank statement reconciliation.

The main navigation drawer lists the three sections first, then a flat folder list, followed by Settings and account/sign-out. Folder navigation filters the Notes home; it does not expand an individual-note tree. Only Notes and Expenses home screens switch through horizontal swipes; Loans uses its explicit section button.

## Source map

- `components/workspace.tsx`: shared shell, navigation, Notes, Settings, drafts and sync state.
- `components/editor.tsx`: BlockNote configuration and writing tools.
- `components/expenses.tsx`, `lib/expenses.ts`: expense UI and ledger rules.
- `components/loans.tsx`, `lib/loans.ts`: loan UI and monthly calculations.
- `components/dropdown.tsx`, `modal.tsx`, `input-dialog.tsx`, `confirm-dialog.tsx`, `action-icon.tsx`: shared controls.
- `app/globals.css`: implemented visual rules. Later overrides take precedence over the older warm-paper styling near the top.
- `lib/model.ts`, `lib/local.ts`, `lib/server.ts`, `lib/schema.ts`: validation, local persistence, sync and database tables.
- `drizzle/`: ordered migrations; apply with `npm run db:migrate` before using new tables.
- `tests/`, `scripts/*browser-check.cjs`, `VALIDATION.md`: automated checks and acceptance evidence.

## Keeping these artifacts current

Update the relevant feature document and design tokens when behavior or styling changes. Describe implemented behavior separately from proposed direction. Include the screen, trigger, resulting state, data implications, offline behavior and relevant verification. Do not copy credentials, connection strings, account identifiers or private note bodies into this folder.

For code changes, follow the repository `AGENTS.md` and read the relevant installed Next.js guide. For UI changes, inspect the final CSS cascade rather than copying an earlier declaration. For money changes, test integer-paise arithmetic, event ordering, corrections, rejected changes and retry behavior before changing displayed totals.
