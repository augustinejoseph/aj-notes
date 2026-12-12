import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import {
  calculateEmi,
  loanClosure,
  loanSchema,
  appendLoanEvent,
  loanLedger,
  loanStates,
  validateLoanRecord,
  nextMonth,
  type Loan,
  type LoanState,
  type LoanAction,
} from "../lib/loans";
import { mutationSchema, hasNoteContent, type RecordRow } from "../lib/model";
const alice = randomUUID(),
  bob = randomUUID();
const details: Loan = {
  name: "Home",
  lender: "Bank",
  loanType: "Home loan",
  arrangement: "combined",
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
  shares: [
    { personId: alice, value: 60 },
    { personId: bob, value: 40 },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
};
function state(extra: Partial<Loan> = {}): LoanState {
  return {
    id: randomUUID(),
    details: { ...details, ...extra },
    events: [],
    lastId: null,
  };
}
function event(s: LoanState, action: LoanAction) {
  return appendLoanEvent(s, randomUUID(), {
    loanId: s.id,
    previousId: s.lastId,
    createdAt: details.createdAt,
    action,
  });
}
function payment(
  s: LoanState,
  amount: number,
  personId = alice,
  month = "2026-01",
  type: "payment" | "prepayment" = "payment",
) {
  return event(s, {
    type,
    personId,
    amount,
    month,
    date: `${month}-15`,
    note: "",
  });
}
describe("loan accounting", () => {
  it("calculates zero-interest and reducing-balance EMI in paise", () => {
    expect(calculateEmi(120000, 0, 12)).toBe(10000);
    expect(calculateEmi(10000000, 12, 12)).toBe(888488);
    expect(nextMonth("2026-12")).toBe("2027-01");
  });
  it("requires shares to total principal or 100% and separates single/combined borrowers", () => {
    expect(loanSchema.safeParse(details).success).toBe(true);
    expect(
      loanSchema.safeParse({
        ...details,
        shareMode: "amount",
        shares: [
          { personId: alice, value: 60000 },
          { personId: bob, value: 40000 },
        ],
      }).success,
    ).toBe(true);
    expect(
      loanSchema.safeParse({
        ...details,
        shares: [{ personId: alice, value: 90 }],
      }).success,
    ).toBe(false);
    expect(
      loanSchema.safeParse({ ...details, arrangement: "single" }).success,
    ).toBe(false);
    expect(
      loanSchema.safeParse({
        ...details,
        shares: [
          { personId: alice, value: 50 },
          { personId: alice, value: 50 },
        ],
      }).success,
    ).toBe(false);
    expect(loanSchema.safeParse({ ...details, manualEmi: null }).success).toBe(
      false,
    );
  });
  it("combines borrowers' contributions and splits interest from principal once per month", () => {
    let s = payment(state(), 6000);
    s = payment(s, 4000, bob);
    const [m] = loanLedger(s, "2026-01");
    expect(m).toMatchObject({
      interest: 1000,
      paid: 10000,
      interestPaid: 1000,
      principalPaid: 9000,
      balance: 91000,
      unpaidInterest: 0,
    });
    expect(s.events).toHaveLength(2);
  });
  it("applies principal prepayments separately and reduces subsequent interest", () => {
    let s = payment(state(), 10000);
    s = payment(s, 20000, bob, "2026-01", "prepayment");
    const months = loanLedger(s, "2026-02");
    expect(months[0]).toMatchObject({
      interestPaid: 1000,
      principalPaid: 29000,
      prepayment: 20000,
      balance: 71000,
    });
    expect(months[1].interest).toBe(710);
    expect(months[1].unpaidInterest).toBe(710);
  });
  it("carries unpaid interest without compounding and pays it before principal", () => {
    let s = payment(state(), 500);
    s = payment(s, 2000, bob, "2026-02");
    const months = loanLedger(s, "2026-02");
    expect(months[0]).toMatchObject({ unpaidInterest: 500, balance: 100000 });
    expect(months[1]).toMatchObject({
      interest: 1000,
      interestPaid: 1500,
      principalPaid: 500,
      balance: 99500,
    });
  });
  it("uses dated floating rates and allows voiding a mistaken reset", () => {
    let s = payment(state(), 10000);
    s = event(s, {
      type: "rate",
      month: "2026-02",
      annualRate: 6,
      repoRate: 3,
      note: "Reset",
    });
    expect(loanLedger(s, "2026-02")[1].interest).toBe(455);
    s = event(s, { type: "void", targetId: s.lastId!, reason: "Wrong rate" });
    expect(loanLedger(s, "2026-02")[1].interest).toBe(910);
    expect(() =>
      event(state({ interestType: "fixed" }), {
        type: "rate",
        month: "2026-02",
        annualRate: 6,
        repoRate: null,
        note: "",
      }),
    ).toThrow("floating");
  });
  it("recalculates calculated EMI on a rate change over remaining tenure", () => {
    let s = payment(state({ emiMode: "calculated", manualEmi: null }), 10000);
    s = event(s, {
      type: "rate",
      month: "2026-02",
      annualRate: 6,
      repoRate: null,
      note: "",
    });
    expect(loanLedger(s, "2026-02")[1].emi).toBe(calculateEmi(91000, 6, 11));
  });
  it("supports prepayments reducing EMI or tenure", () => {
    const base = payment(
      state({ amount: 120000, annualRate: 0, manualEmi: 10000 }),
      30000,
      alice,
      "2026-01",
      "prepayment",
    );
    const tenure = loanLedger(base, "2026-01", true);
    const reduced = event(base, {
      type: "settings",
      emiMode: "manual",
      manualEmi: 10000,
      prepaymentReduction: "emi",
    });
    const emi = loanLedger(reduced, "2026-01", true);
    expect(tenure[1].emi).toBe(10000);
    expect(emi[1].emi).toBe(8182);
    expect(tenure.at(-1)?.month).toBe("2026-10");
    expect(emi.at(-1)?.month).toBe("2026-12");
    expect(emi.at(-1)?.balance).toBe(0);
  });
  it("keeps actual payments intact when changing projected EMI", () => {
    const s = payment(state(), 10000);
    const changed = event(s, {
      type: "settings",
      emiMode: "manual",
      manualEmi: 15000,
      prepaymentReduction: "tenure",
    });
    expect(loanLedger(changed, "2026-01")[0].paid).toBe(10000);
    expect(loanLedger(changed, "2026-01", true)[1].emi).toBe(15000);
  });
  it("rejects overpayments, foreign borrowers, future payments and stale event chains", () => {
    expect(() => payment(state(), 200000)).toThrow("exceed");
    expect(() => payment(state(), 1000, randomUUID())).toThrow("borrower");
    expect(() => payment(state(), 1000, alice, "2200-01")).toThrow(
      "after they happen",
    );
    const s = payment(state(), 10000);
    expect(() =>
      appendLoanEvent(s, randomUUID(), {
        loanId: s.id,
        previousId: null,
        createdAt: details.createdAt,
        action: {
          type: "settings",
          emiMode: "manual",
          manualEmi: 10000,
          prepaymentReduction: "tenure",
        },
      }),
    ).toThrow("another device");
  });
  it("voids payments without losing the original history", () => {
    let s = payment(state(), 10000);
    const targetId = s.lastId!;
    s = event(s, { type: "void", targetId, reason: "Wrong amount" });
    expect(loanLedger(s, "2026-01")[0].paid).toBe(0);
    expect(s.events).toHaveLength(2);
    expect(() => event(s, { type: "void", targetId, reason: "Again" })).toThrow(
      "active",
    );
  });
  it("bounds projections for an EMI that cannot cover interest", () => {
    const months = loanLedger(state({ manualEmi: 500 }), "2026-01", true);
    expect(months.length).toBe(2);
    expect(months.at(-1)?.balance).toBe(100000);
  });
});
describe("loan boundaries", () => {
  it("requires loan people rather than expense people", () => {
    const rows: RecordRow[] = [alice, bob].map((id) => ({
      id,
      kind: "people",
      revision: 1,
      deleted: false,
      data: { name: id },
    }));
    expect(() =>
      validateLoanRecord("loans", randomUUID(), details, rows),
    ).toThrow("loan people");
    expect(() =>
      validateLoanRecord(
        "loans",
        randomUUID(),
        details,
        rows.map((r) => ({ ...r, kind: "loan_people" })),
      ),
    ).not.toThrow();
  });
  it("accepts immutable loan mutations and rejects overwrites or malformed money", () => {
    const mutation = {
      id: randomUUID(),
      entityId: randomUUID(),
      kind: "loans",
      baseRevision: 0,
      deleted: false,
      data: details,
    };
    expect(mutationSchema.safeParse(mutation).success).toBe(true);
    expect(
      mutationSchema.safeParse({ ...mutation, deleted: true }).success,
    ).toBe(false);
    expect(
      mutationSchema.safeParse({ ...mutation, baseRevision: 1 }).success,
    ).toBe(false);
    expect(
      mutationSchema.safeParse({
        ...mutation,
        data: { ...details, amount: 1.2 },
      }).success,
    ).toBe(false);
  });
  it("reconstructs an event chain irrespective of download order and excludes rejected entries", () => {
    const s = payment(payment(state(), 6000), 4000, bob);
    const rows: RecordRow[] = [
      { id: s.id, kind: "loans", revision: 1, deleted: false, data: s.details },
      ...s.events.toReversed().map((e) => ({
        id: e.id,
        kind: "loan_events" as const,
        revision: 1,
        deleted: false,
        data: e.data,
      })),
    ];
    const rebuilt = loanStates(rows)[0];
    expect(rebuilt.lastId).toBe(s.lastId);
    expect(loanLedger(rebuilt, "2026-01")[0].paid).toBe(10000);
    expect(
      loanStates([{ ...rows[0], data: { ...details, syncError: "Rejected" } }]),
    ).toHaveLength(0);
  });
});
it("recognizes titles, body text, diagrams and images as note content, but ignores whitespace and empty blocks", () => {
  expect(
    hasNoteContent({
      title: "  ",
      document: [
        { type: "paragraph", content: [{ type: "text", text: " \n " }] },
      ],
    }),
  ).toBe(false);
  expect(hasNoteContent({ title: "Title only", document: [] })).toBe(true);
  expect(
    hasNoteContent({
      document: [
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    }),
  ).toBe(true);
  expect(
    hasNoteContent({
      document: [{ type: "image", props: { url: "/api/images/example" } }],
    }),
  ).toBe(true);
  expect(hasNoteContent({ document: [{ type: "image", props: {} }] })).toBe(
    false,
  );
  expect(
    hasNoteContent({
      document: [{ type: "mermaid", props: { code: "graph TD; A-->B" } }],
    }),
  ).toBe(true);
});

describe("loan closure", () => {
  it("freezes the ledger without erasing debt or history, and can be reopened", () => {
    const paid = payment(state(), 10000);
    const closed = event(paid, {
      type: "close",
      date: "2026-01-31",
      note: "Settled with lender",
    });
    expect(loanClosure(closed)?.date).toBe("2026-01-31");
    expect(loanLedger(closed, "2026-04", true)).toEqual(
      loanLedger(paid, "2026-01"),
    );
    expect(loanLedger(closed).at(-1)?.balance).toBe(91000);
    expect(() => payment(closed, 10000)).toThrow("Reopen");
    expect(() =>
      event(closed, { type: "close", date: "2026-02-01", note: "" }),
    ).toThrow("Reopen");
    const reopened = event(closed, { type: "reopen" });
    expect(loanClosure(reopened)).toBeNull();
    expect(loanLedger(reopened, "2026-02")).toHaveLength(2);
  });
  it("rejects closing before recorded payments, before the loan, or in the future", () => {
    expect(() =>
      event(payment(state(), 10000), {
        type: "close",
        date: "2026-01-01",
        note: "",
      }),
    ).toThrow("recorded activity");
    expect(() =>
      event(state(), { type: "close", date: "2025-12-31", note: "" }),
    ).toThrow("closing date");
    expect(() =>
      event(state(), { type: "close", date: "2199-01-01", note: "" }),
    ).toThrow("closing date");
    expect(() => event(state(), { type: "reopen" })).toThrow("already open");
  });
});
