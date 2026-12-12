# Expenses section

## Purpose and meaning

Expenses at `/expenses` tracks personal INR transfers that have already happened: money owed to the user and money the user owes. It is not a monthly budget, a bank import or a loan amortization model. Expense people are stored in `people`; loan people are stored in `loan_people`. Never merge these lists implicitly, even when names are the same.

**Owed to you** is a receivable. **You owe** is a payable. Do not offset the two directions into one ambiguous balance. Each amount is a positive integer number of paise; the direction carries its meaning. Inputs accept rupees with at most two decimals and displays use INR/en-IN formatting.

## Home screen

The section has two primary balance cards, overdue subtotals, person balances, existing charts, filters and a list of entries. Person balances retain separate receivable/payable amounts. Filter by search, person, direction, overdue and history inclusion. Search matches the saved person's name and reason. Closed and voided entries are hidden by default unless history is included.

The floating add control opens the entry form. A row shows the person, reason/date, direction and remaining amount. Selecting it opens detail, repayment controls and event history. Horizontal home swipes return to Notes; controls, dialogs and horizontally scrollable tables must keep their own interactions.

## Entry fields

| Field            | Rules and meaning                                                           |
| ---------------- | --------------------------------------------------------------------------- |
| Person           | Select a saved expense person or create one; trimmed name, 1–200 characters |
| Direction        | Receivable or payable; always label with the user's perspective             |
| Amount           | Positive INR amount, at most two decimal places, stored in integer paise    |
| Reason           | Required, trimmed, up to 1000 characters                                    |
| Transaction date | A valid `YYYY-MM-DD` calendar date; defaults to the device's current date   |
| Due date         | Optional valid date used for overdue reporting                              |
| Created at       | ISO timestamp retained across corrections                                   |

Duplicate names are checked case insensitively in the expense-person list. Similar-name suggestions help users select an existing person rather than creating duplicates. A loan person is not a valid expense person.

## Lifecycle

| State            | Meaning / next actions                                                        |
| ---------------- | ----------------------------------------------------------------------------- |
| Open             | Original balance remains and no active repayment has reduced it               |
| Partially repaid | Some repayment is recorded, with an outstanding remainder                     |
| Repaid           | Remaining amount is zero; the user may close it                               |
| Closed           | A fully repaid entry has been explicitly closed                               |
| Voided           | The entry is cancelled with a reason; it contributes zero to current balances |

Repayments are separate positive amounts with a date. Receivables use “Receive repayment”; payables use “Pay back”. Partial repayments remain visible in progress and history. Reject payments beyond the remaining balance or against a closed/voided entry. Closing is explicit and only available for a fully repaid, open entry.

A correction event updates details with a reason. It cannot rewrite creation time, reduce the amount below active repayments, or change direction after money has been repaid without first voiding those repayments. Voiding a repayment records a target event and reason; it does not delete the original payment. A closed entry automatically reopens if a correction restores a balance. Voiding the whole entry also leaves its history intact.

## Ledger and sync

The initial expense and every subsequent `expense_events` row are immutable. Events reference `previousId`; the current view is reconstructed by following the chain. Each account's server mutations are serialized, and a stale concurrent event is rejected rather than replacing accepted history. People, new entries and related outbox records can be committed atomically on the device.

Relevant tables are `people`, `expenses`, `expense_events`, shared `changes` and `receipts`. Validations exist in both local save and server mutation paths; keep both when changing rules. New clients must apply `0001_expenses.sql` through the ordered migration runner.

Rejected changes remain on the originating device under Changes needing review and do not affect accepted balances. Review the proposed values, sync, then create a correct new event. Dismissing a rejection hides its notice but retains the local proposal until sign-out. Unresolved changes participate in the sign-out warning. Never silently drop rejected financial data.

Existing downloaded entries can be viewed and updated offline. The next successful sync publishes append-only changes and pulls server changes. Lost-response retries reuse a receipt; they must not duplicate a repayment. The list, totals and status are all derived from accepted history, not from an unvalidated sum of raw event rows.

## Visual direction

Use the common cool workspace palette and typography. Receivable green (`#365c3a` on `#edf3e8`) and payable brown (`#8a461d` on `#fbefe4`) supplement explicit direction labels. Summary amounts are 24px with tabular numerals; row amounts are 16px. Row metadata is 11–12px. Keep amounts grouped and aligned; do not replace precise values with decorative charts.

The white list has a 1px `--line` border and 10px radius, with 10px 14px row padding and thin row dividers. Financial filters wrap on small screens. Person-balance tables scroll inside their wrapper. Charts use two columns on larger screens and one at ≤650px. Reuse existing forms and dialogs with explicit labels, errors and a saving state.

## Checks

Use `tests/expenses.test.ts`, API/integration checks, and `scripts/expenses-browser-check.cjs`. Cover both directions for one person, partial/full repayments, overpayment rejection, close/reopen, detail corrections, repayment voids, whole-entry voids, overdue filtering, separate balances, offline reopening, concurrent rejected repayments, lost-response retry, focus restoration and phone overflow.
