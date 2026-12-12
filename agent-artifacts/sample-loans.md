# Sample loan data

## Snapshot and intent

This is a fictional local review dataset, frozen as of **12 December 2026**. Most completed monthly history runs through **November 2026**. The active bridge loan also has one December contribution so the current-month split is visible. Other active loans have not been given invented December payments; the app therefore includes their current-month accrued interest when viewed in December.

All names begin with **Sample ·**. Lender names, annual interest paths and repo references are invented for exercising the interface. They are not actual RBI policy history, lender offers or personal financial records. All amounts are INR.

The dataset contains **7 loans, 3 loan people and 545 loan events**: **555 records** in total. The separate people are Sample · Me, Sample · Partner and Sample · Parent. No expense person is added, reused or renamed.

[The JSON inventory](sample-loans-manifest.json) records the scenario counts, rate paths, shares/modes and expected accounting totals without including a real account ID or connection string.

## Scenarios

| Loan                               | Original amount | Original tenure          | Terms and people                                                                                        | History to inspect                                                                                                                                                     |
| ---------------------------------- | --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home · 25-year floating            | ₹60,00,000      | 300 months from Jan 2016 | Floating, calculated EMI, 60% / 40% shares; prepayments reduce tenure                                   | 131 paid months across two borrowers; seven resets; four principal-prepayment contributions; 273 events                                                                |
| Education · 10-year fixed          | ₹8,00,000       | 120 months from Jan 2018 | Fixed 10.5%, manual EMI ₹11,000, single borrower                                                        | 107 monthly payments, ₹25,000 principal prepayment in Jun 2021; 108 events                                                                                             |
| Car · Shared rupee shares          | ₹12,00,000      | 60 months from Jan 2024  | Fixed 9.25%, manual starting EMI ₹25,000; ₹7,00,000 / ₹5,00,000 assigned shares; prepayments reduce EMI | Two contributions each month, ₹75,000 prepayment by Partner in Jun 2025; 71 events                                                                                     |
| Personal · 12-month paid off       | ₹1,20,000       | 12 months from Jan 2026  | Fixed 11.5%, calculated EMI, single borrower                                                            | ₹15,000 prepayment in Aug 2026; capped final EMI and zero balance; 12 events                                                                                           |
| Family · Six-month zero interest   | ₹60,000         | 6 months from Jun 2026   | Fixed 0%, calculated EMI, 50% / 30% / 20%                                                               | Three payers per month; paid off in Nov 2026; no interest; 18 events                                                                                                   |
| Renovation · Rates and corrections | ₹10,00,000      | 84 months from Jan 2023  | Floating, calculated EMI, single borrower; prepayments reduce EMI                                       | Three resets; missed Feb 2024 EMI; half EMI Mar 2024; unpaid-interest catch-up Apr 2024; retained/voided duplicate in Jun 2025; ₹60,000 prepayment Sep 2025; 52 events |
| Bridge · Active short term         | ₹2,40,000       | 18 months from Jul 2026  | Fixed 0%, manual EMI ₹15,000; ₹1,44,000 / ₹96,000 assigned shares                                       | Five completed monthly pairs plus Me's ₹9,000 December contribution; Partner's ₹6,000 December share is still pending; 11 events                                       |

## Floating-rate paths

These are **fictional applied annual rates**. The reference repo value is recorded separately, and the app displays the spread where available. The sample generator does not infer pass-through from a policy-rate feed.

| Loan       | Effective month    | Applied annual loan rate | Reference repo rate |
| ---------- | ------------------ | ------------------------ | ------------------- |
| Home       | Jan 2016, original | 9.25%                    | 6.75%               |
| Home       | Apr 2017           | 8.65%                    | 6.25%               |
| Home       | Oct 2019           | 8.15%                    | 5.15%               |
| Home       | Jul 2020           | 7.10%                    | 4.00%               |
| Home       | Oct 2022           | 8.60%                    | 5.90%               |
| Home       | Apr 2023           | 9.10%                    | 6.50%               |
| Home       | Jul 2025           | 8.35%                    | 5.50%               |
| Home       | Apr 2026           | 7.95%                    | 5.25%               |
| Renovation | Jan 2023, original | 10.00%                   | 6.00%               |
| Renovation | Jan 2024           | 11.00%                   | 6.50%               |
| Renovation | Apr 2025           | 9.20%                    | 5.50%               |
| Renovation | Jan 2026           | 8.75%                    | 5.25%               |

The Home example includes ₹1,00,000 by Me in Dec 2019, ₹2,00,000 by Partner in Mar 2021, and ₹1,00,000 by Me plus ₹2,00,000 by Partner in Sep 2024. This lets the payer totals distinguish EMI responsibility from additional principal paid by each person.

## Expected snapshot totals

These use the application's monthly model as of December 2026, not daily bank calculations. Current unpaid interest is listed in the JSON inventory; the outstanding column below is principal only.

| Loan             | Outstanding principal | Interest paid |
| ---------------- | --------------------- | ------------- |
| Home             | ₹41,41,772.45         | ₹48,02,498.95 |
| Education        | ₹51,941.85            | ₹4,53,941.85  |
| Car              | ₹5,20,916.38          | ₹2,36,725.47  |
| Personal         | ₹0.00                 | ₹7,069.34     |
| Six-month family | ₹0.00                 | ₹0.00         |
| Renovation       | ₹4,93,574.38          | ₹3,05,900.73  |
| Bridge           | ₹1,56,000.00          | ₹0.00         |

As time advances, the app may accrue further interest for months without payments. The dataset itself deliberately stays fixed so reruns are deterministic. Do not change old events merely to make an old snapshot look current.

## Reusing the local seed

From the `aj-notes` repository, using Node 24 or newer:

```sh
npm run db:seed:loans
```

The command loads the existing local configuration through `scripts/load-config.mjs`. It refuses non-loopback database hosts, any database name other than `aj_notes_local`, multiple/missing accounts, or an account that does not match configured `ALLOWED_EMAIL`. Credentials and real account IDs are not written into these artifacts.

The loan tables must already exist; if they do not, apply `npm run db:migrate` to the intended local database first. This seed does not create a database, account or authentication bypass. It is separate from `npm run db:seed`, which seeds the older Notes/Expenses examples.

`scripts/loan-samples.mjs` generates the original terms and complete predecessor-linked histories using the same `loanSchema`, `appendLoanEvent` and `loanLedger` functions as the app. It allocates shared monthly totals down to the final paise, caps final payments/prepayments to the balance, and retains the deliberate correction as original + void + replacement.

`scripts/seed-loans.mjs` writes all additions in one owner-locked transaction, with deterministic IDs under a dedicated sample namespace. Existing IDs are skipped, not updated or deleted. Every inserted row also gets a `changes` entry so existing clients receive the samples through normal Sync. A rerun of an already complete seed inserts zero records and zero new change-log entries. User-added events on sample loans are preserved; rerunning the original seed is not a reset operation.

Open the app and press **Sync**, then open **Loans**. A browser already open before seeding may not show the records until it pulls changes. Long histories are available in the monthly ledger and the expandable payment/rate history.

## Verification and safe maintenance

- `tests/loan-samples.test.ts` checks deterministic IDs, schema-valid mutations, scenario coverage, long-term history, rate/prepayment counts, partial/missed/catch-up behavior, void handling, paid-off loans, current-month contribution and nonnegative payoff projections.
- The first local run added 555 records. A second run added zero records. Read-back verification matched all 555 stored rows exactly and found exactly 555 sync-change entries, confirming the rerun did not duplicate history.
- Verify the stored sample rows and their change-log entries against the generated namespace before claiming the local update succeeded.
- Keep snapshots fictional. Never paste real lender statements, account IDs, credentials or private payment references into the generator or artifacts.
- If changing the original sample dataset after it has been seeded, plan an explicit version/migration strategy. Editing this generator alone does not overwrite existing immutable rows, and inserting an event in the middle of an existing chain would require a deliberate data change. Do not delete unrelated data to refresh examples.
