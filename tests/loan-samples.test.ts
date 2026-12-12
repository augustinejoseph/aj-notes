import { expect, it } from "vitest";
import { buildLoanSamples, SAMPLE_AS_OF } from "../scripts/loan-samples.mjs";
import { loanStates, loanLedger, liveLoanEvents } from "../lib/loans";
import { mutationSchema, type RecordRow } from "../lib/model";

it("builds deterministic, valid sample loans with long histories, shared contributions, rate changes and corrections", () => {
  const rows = buildLoanSamples("sample-owner") as RecordRow[];
  expect(buildLoanSamples("sample-owner")).toEqual(rows);
  expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  for (const row of rows)
    expect(
      mutationSchema.safeParse({
        id: row.id,
        kind: row.kind,
        entityId: row.id,
        baseRevision: 0,
        deleted: false,
        data: row.data,
      }).success,
    ).toBe(true);
  expect(rows.filter((r) => r.kind === "loan_people")).toHaveLength(3);
  expect(
    rows.every((r) => ["loan_people", "loans", "loan_events"].includes(r.kind)),
  ).toBe(true);
  const states = loanStates(rows);
  expect(states).toHaveLength(7);
  const home = states.find((s) => s.details.loanType === "Home")!;
  expect(home.details.tenureMonths).toBe(300);
  expect(loanLedger(home, SAMPLE_AS_OF.slice(0, 7)).length).toBeGreaterThan(
    120,
  );
  expect(home.events.filter((e) => e.data.action.type === "rate")).toHaveLength(
    7,
  );
  expect(
    home.events.filter((e) => e.data.action.type === "prepayment"),
  ).toHaveLength(4);
  expect(states.some((s) => s.details.shareMode === "amount")).toBe(true);
  expect(states.some((s) => s.details.emiMode === "manual")).toBe(true);
  for (const state of states) {
    const months = loanLedger(state, SAMPLE_AS_OF.slice(0, 7), true);
    expect(
      months.every(
        (m) =>
          m.balance >= 0 &&
          m.unpaidInterest >= 0 &&
          Number.isInteger(m.balance),
      ),
    ).toBe(true);
    expect(months.at(-1)?.balance).toBe(0);
    expect(months.at(-1)?.unpaidInterest).toBe(0);
  }
  const renovation = states.find((s) => s.details.loanType === "Renovation")!;
  const history = loanLedger(renovation, "2024-04");
  expect(history.find((m) => m.month === "2024-02")?.paid).toBe(0);
  expect(
    history.find((m) => m.month === "2024-03")!.unpaidInterest,
  ).toBeGreaterThan(0);
  expect(history.find((m) => m.month === "2024-04")?.unpaidInterest).toBe(0);
  expect(renovation.events.some((e) => e.data.action.type === "void")).toBe(
    true,
  );
  expect(liveLoanEvents(renovation).length).toBe(renovation.events.length - 2);
  for (const name of ["Personal", "Family"]) {
    const state = states.find((s) => s.details.loanType === name)!;
    const end = loanLedger(state, SAMPLE_AS_OF.slice(0, 7)).at(-1)!;
    expect(end.balance + end.unpaidInterest).toBe(0);
  }
  const bridge = states.find((s) => s.details.loanType === "Family bridge")!;
  expect(loanLedger(bridge, "2026-12").at(-1)?.paid).toBe(900000);
});
