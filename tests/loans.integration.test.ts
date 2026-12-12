import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "../lib/db";
import { mutate, pullChanges } from "../lib/server";
import { loanStates, loanLedger, type Loan } from "../lib/loans";
import type { Mutation, Kind } from "../lib/model";
const url = process.env.NOTES_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (
    !["localhost", "127.0.0.1"].includes(parsed.hostname) ||
    parsed.port !== "5544" ||
    parsed.pathname !== "/aj_notes_test"
  )
    throw new Error(
      "Use the isolated local aj_notes_test database on port 5544",
    );
  process.env.DATABASE_URL = url;
}
describe.skipIf(!url)("loan PostgreSQL sync", () => {
  afterAll(async () => {
    if (url) await sql().end();
  });
  async function fixture() {
    const owner = randomUUID(),
      personId = randomUUID(),
      loanId = randomUUID();
    await sql()`INSERT INTO users(id,email) VALUES (${owner},${owner + "@example.test"})`;
    const mutation = (
      kind: Kind,
      entityId: string,
      data: Mutation["data"],
    ): Mutation => ({
      id: randomUUID(),
      kind,
      entityId,
      data,
      baseRevision: 0,
      deleted: false,
    });
    await mutate(owner, mutation("loan_people", personId, { name: "Self" }));
    const details: Loan = {
      name: "Test loan",
      lender: "Bank",
      loanType: "Personal",
      arrangement: "single",
      interestType: "floating",
      amount: 100000,
      annualRate: 12,
      repoRate: 6,
      tenureMonths: 12,
      startMonth: "2026-01",
      emiMode: "manual",
      manualEmi: 10000,
      prepaymentReduction: "tenure",
      shareMode: "percent",
      shares: [{ personId, value: 100 }],
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    await mutate(owner, mutation("loans", loanId, details));
    const payment = () =>
      mutation("loan_events", randomUUID(), {
        loanId,
        previousId: null,
        createdAt: details.createdAt,
        action: {
          type: "payment",
          personId,
          amount: 10000,
          date: "2026-01-15",
          month: "2026-01",
          note: "Contribution",
        },
      });
    return { owner, personId, loanId, mutation, details, payment };
  }
  it("persists and pulls loan history, and retries a payment idempotently", async () => {
    const f = await fixture(),
      m = f.payment();
    const first = await mutate(f.owner, m);
    expect(first.rows).toHaveLength(1);
    expect(await mutate(f.owner, m)).toEqual(first);
    const pulled = await pullChanges(f.owner, 0);
    const rows = pulled.changes.map((c) => c.payload);
    const state = loanStates(rows)[0];
    expect(state.events).toHaveLength(1);
    expect(loanLedger(state, "2026-01")[0]).toMatchObject({
      interestPaid: 1000,
      principalPaid: 9000,
      balance: 91000,
    });
  });
  it("rejects a concurrent stale payment instead of silently losing or double-counting it", async () => {
    const f = await fixture();
    const results = await Promise.all([
      mutate(f.owner, f.payment()),
      mutate(f.owner, f.payment()),
    ]);
    expect(results.filter((r) => r.rows.length === 1)).toHaveLength(1);
    expect(results.filter((r) => "rejected" in r)).toHaveLength(1);
  });
  it("rejects foreign borrowers, expense people and edits to immutable loan history", async () => {
    const f = await fixture(),
      other = await fixture();
    const result = await mutate(
      f.owner,
      f.mutation("loans", randomUUID(), {
        ...f.details,
        shares: [{ personId: other.personId, value: 100 }],
      }),
    );
    expect(result).toHaveProperty("rejected");
    const expensePersonId = randomUUID();
    await mutate(
      f.owner,
      f.mutation("people", expensePersonId, { name: "Expense only" }),
    );
    expect(
      await mutate(
        f.owner,
        f.mutation("loans", randomUUID(), {
          ...f.details,
          shares: [{ personId: expensePersonId, value: 100 }],
        }),
      ),
    ).toHaveProperty("rejected");
    expect(
      await mutate(f.owner, {
        ...f.mutation("loans", f.loanId, f.details),
        baseRevision: 1,
      }),
    ).toHaveProperty("rejected");
    const changes = await pullChanges(other.owner, 0);
    expect(changes.changes.some((c) => c.payload.id === f.loanId)).toBe(false);
  });
});
