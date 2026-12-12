# Loans section

## Purpose and scope

Loans at `/loans` tracks single and combined INR loans, each borrower's contributions, principal prepayments and manually entered lender rate changes. It shows paid interest, paid principal, outstanding principal, unpaid interest, a monthly ledger and an estimated payoff schedule. It supports decisions using a transparent monthly model; it does not reconcile a lender's daily-interest statement automatically.

Loan people live in `loan_people`, independently of expense `people`. Creating a borrower does not create a login, share data or grant access. The list screen provides Add loan and Loan person actions, loan cards and a disclosure listing saved loan people. Selecting a card opens detail inside the same `/loans` section; All loans returns to the list.

## Loan creation

| Field                | Meaning / constraints                                                          |
| -------------------- | ------------------------------------------------------------------------------ |
| Name                 | Required, 1–200 trimmed characters; placeholder such as “Our home loan”        |
| Type                 | Required, up to 100 characters; examples: home, car, personal, education       |
| Lender               | Optional, up to 200 characters                                                 |
| Borrowers            | Single means exactly one; combined means at least two; each person only once   |
| Interest type        | Fixed or floating                                                              |
| Principal            | Positive amount in INR, stored as integer paise                                |
| Annual rate          | 0–100%, including zero-interest loans                                          |
| Reference repo rate  | Optional 0–100%; informational reference, not an automatic feed                |
| Tenure               | Original tenure, integer 1–600 months                                          |
| First EMI month      | `YYYY-MM`, valid month, year 1900–2200                                         |
| EMI mode             | Calculated from amount/rate/tenure, or manual lender EMI                       |
| Manual EMI           | Positive amount required in manual mode                                        |
| Prepayment reduction | Keep EMI and reduce tenure, or recalculate EMI over remaining original tenure  |
| Share format         | Percentages totaling exactly 100%, or rupee allocations totaling the principal |
| Created at           | ISO timestamp                                                                  |

Percent shares are numeric percentages; rupee shares are stored as integer paise. A single borrower owns the full share. Custom shares represent expected responsibility, not a restriction that prevents one borrower paying more in a particular month.

For an existing loan, the current UI expects original terms and payment/rate history from its first EMI month. There is no opening-outstanding-balance shortcut. Missing historical payments therefore appear as missing payments, rather than being inferred or invented.

## Contributions and prepayments

An EMI payment records **one payer, amount, payment date, EMI month and optional note**. Multiple people can contribute to the same EMI month. A late contribution can be assigned to the month it covers; the chosen EMI month determines where the monthly model allocates it. Future actual payments are rejected. Payers must be among that loan's borrowers.

A principal prepayment records the same payer/date/amount information, with the month matching the actual payment date. It reduces principal, not accrued interest. It cannot precede the first EMI month or exceed the model's remaining principal after that month's EMI contributions. Each payer's prepayments remain separate in the summary and history.

An incorrect payment, prepayment or rate change is voided with a reason. The original event remains visible; add a replacement separately. A target cannot be voided twice. If changing history would make later payments exceed the balance, correct dependent entries explicitly instead of creating a negative balance.

## Monthly calculation rules

1. Start with the opening principal and any unpaid interest carried from earlier months.
2. Apply the effective loan-rate change for that EMI month. If more than one active rate event has the same month, the later event in the loan's history chain wins.
3. Charge monthly interest as `round(opening principal × annual rate / 1200)`, in paise.
4. Sum actual EMI contributions assigned to the month. Allocate them to all accrued unpaid interest first, then principal.
5. Apply principal prepayments after that month's interest and EMI allocation.
6. Carry remaining principal and unpaid interest to the next month. Unpaid interest does not compound in this model.
7. For prepayments that reduce EMI, calculate the next EMI over the remaining original tenure. For tenure reduction, retain the EMI.

Calculated EMI uses the standard monthly reducing-balance formula and rounds up to a whole paise. At a zero rate it is principal divided by the number of months, rounded up. Fixed-rate loans do not accept rate-change events.

Calculated mode recomputes EMI on a floating-rate reset over the remaining original tenure. Manual mode retains the entered starting EMI across rate changes; the selected prepayment EMI-reduction rule can still recalculate the EMI after a prepayment. Settings are projection inputs applied while replaying original history, not date-effective amendments to past actual payments. The UI explicitly states this behavior. Changing Settings does not rewrite contribution amounts.

Current-month interest is included. No daily accrual, bank holidays, processing fees, insurance, late fees, penalties or capitalization of unpaid interest is modeled. These limits must remain visible near the figures. Repo reference values and sample rates are not claims about current RBI policy.

## Floating rates and repo adjustments

Record the **applied annual loan rate** and its effective EMI month from the lender, with an optional reference repo rate and explanatory note. Do not assume a repo change passes through immediately, fully or on the same date. The history can display the reference repo and the spread between the applied annual loan rate and that reference. Initial reference repo/spread is shown when provided.

Rate changes are manual historical events; future rate events are not accepted. There is no scheduled rate fetch, lender integration or automatic news monitoring.

## Detail screen

| Area               | Information                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loan header        | Name, lender/type, single/combined, fixed/floating, principal, first EMI month, original tenure and applied rate                                    |
| Summary cards      | Outstanding principal and unpaid interest; principal paid and included prepayments; interest paid/accrued; projected next EMI and reduction setting |
| Who paid what      | Borrower, assigned share, estimated next-EMI share, actual EMI contributions, actual prepayments and total paid                                     |
| Monthly ledger     | Month, rate, interest accrued, EMI paid, prepayments, interest paid, principal paid, principal left and payer breakdown                             |
| Payoff projection  | Estimated payoff month, remaining months, future interest and total interest including history                                                      |
| Projected schedule | Expandable monthly projected EMI, interest, principal paid and balance                                                                              |
| History            | Payments, prepayments, rates, settings and correction reasons, including voided originals                                                           |
| Rejected changes   | Unsynced proposals that require review; excluded from accepted totals                                                                               |

Future projection months assume the estimated EMI is fully paid, using the recorded rates/settings. The final payment is capped to the remaining total due. A non-amortizing EMI or an unresolved projection limit produces an explanatory message instead of a false payoff date. A zero principal balance with unpaid interest is not fully paid.

Expected EMI shares are estimates rounded for display; the actual contribution ledger is authoritative. Do not infer inter-borrower reimbursements or debts merely because someone contributes above/below their share. Those are outside the current model.

## Storage, history and offline use

`loans` holds original terms; `loan_people` holds the separate person list; `loan_events` holds an immutable predecessor-linked history. Events support payment, prepayment, rate, settings and void actions. Monetary values are integer paise. Validation is shared by local save and server mutation paths.

Local records and outbox changes are atomic. Server writes serialize by owner. Mutation receipts make accepted retries idempotent. Concurrent stale events are rejected for review rather than merged into a conflicting history chain. Loan rows and events participate in the existing owner-scoped sync and offline shell; loan people do not leak into Expense selectors. Apply `0002_loans.sql` using `npm run db:migrate` before using a database without the loan tables.

The current UI does not offer general editing/deletion of original loan terms, borrower shares or person names, bank imports, borrower access sharing or a scheduled future-prepayment simulator. Describe these as absent rather than implying support through the Settings action.

## Design and checks

Use the shared `.expenses` financial container, wrapping action rows, auto-fit loan cards/totals and scrollable tables. The loan form uses a maximum 620px modal, 16px field gaps, explicit placeholders and a distinct borrower chooser. Keep exact INR amounts visible. Financial history must remain accessible when the table is scrolled on a phone.

Check `tests/loans.test.ts`, `tests/loans.integration.test.ts` and `scripts/loans-browser-check.cjs`. Cover percent/rupee shares, fixed/floating and zero rates, manual/calculated EMI, multiple payers, partial/missed payments, prepayment choices, dated rate resets, voids, overpayments, stale event chains, person/account isolation, local transaction integrity, retry, offline reload and 390/768/1440px layouts. [Sample loan data](sample-loans.md) provides long-lived histories for visual and functional review.
