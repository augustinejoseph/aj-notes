import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  appendEvent,
  createState,
  expenseSchema,
  expenseStates,
  isOverdue,
  parseMoney,
  totals,
} from "../lib/expenses";
import type { ExpenseAction, ExpenseState } from "../lib/expenses";
import { mutationSchema } from "../lib/model";
const details = () => ({
  personId: randomUUID(),
  direction: "receivable" as const,
  amount: 10000,
  reason: "Dinner",
  date: "2026-12-11",
  dueDate: "2026-12-12",
  createdAt: "2026-12-11T12:00:00.000Z",
});
const fresh = () => createState(randomUUID(), details());
const add = (s: ExpenseState, action: ExpenseAction) =>
  appendEvent(s, randomUUID(), {
    entryId: s.id,
    previousId: s.lastId,
    createdAt: "2026-12-11T13:00:00.000Z",
    action,
  });
describe("expense ledger", () => {
  it("parses rupees exactly into paise and rejects invalid amounts", () => {
    expect(parseMoney("12.34")).toBe(1234);
    expect(parseMoney("0.01")).toBe(1);
    for (const value of [
      "0",
      "-1",
      "1.234",
      "Infinity",
      "1e5",
      "",
      "99999999999999999999",
    ])
      expect(() => parseMoney(value)).toThrow();
  });
  it("rejects impossible dates and malformed records", () => {
    expect(
      expenseSchema.safeParse({ ...details(), date: "2026-02-30" }).success,
    ).toBe(false);
    expect(
      expenseSchema.safeParse({ ...details(), dueDate: "2026-13-01" }).success,
    ).toBe(false);
    const m = {
      id: randomUUID(),
      entityId: randomUUID(),
      kind: "expenses",
      baseRevision: 0,
      deleted: false,
      data: details(),
    };
    expect(mutationSchema.safeParse(m).success).toBe(true);
    expect(mutationSchema.safeParse({ ...m, deleted: true }).success).toBe(
      false,
    );
    expect(mutationSchema.safeParse({ ...m, baseRevision: 1 }).success).toBe(
      false,
    );
  });
  it("tracks partial repayment, repayment in full, and manual closure", () => {
    const start = fresh(),
      partial = add(start, {
        type: "repayment",
        amount: 2500,
        date: "2026-12-11",
      });
    expect(partial.status).toBe("Partially repaid");
    expect(partial.remaining).toBe(7500);
    expect(start.repayments).toHaveLength(0);
    expect(() => add(partial, { type: "close" })).toThrow();
    const repaid = add(partial, {
      type: "repayment",
      amount: 7500,
      date: "2026-12-11",
    });
    expect(repaid.status).toBe("Repaid");
    expect(add(repaid, { type: "close" }).status).toBe("Closed");
    expect(() =>
      add(repaid, { type: "repayment", amount: 1, date: "2026-12-11" }),
    ).toThrow();
  });
  it("voids repayment once and reopens a closed entry without losing history", () => {
    const paid = add(fresh(), {
        type: "repayment",
        amount: 10000,
        date: "2026-12-11",
      }),
      closed = add(paid, { type: "close" });
    const corrected = add(closed, {
      type: "void-repayment",
      targetId: paid.lastId!,
      reason: "Wrong transfer",
    });
    expect(corrected.status).toBe("Open");
    expect(corrected.remaining).toBe(10000);
    expect(corrected.events.at(-1)?.reopened).toBe(true);
    expect(corrected.events).toHaveLength(3);
    expect(closed.repayments[0].voided).toBe(false);
    expect(() =>
      add(corrected, {
        type: "void-repayment",
        targetId: paid.lastId!,
        reason: "Again",
      }),
    ).toThrow();
  });
  it("keeps corrected details and prevents invalid reductions or direction changes", () => {
    const partial = add(fresh(), {
      type: "repayment",
      amount: 2500,
      date: "2026-12-11",
    });
    expect(() =>
      add(partial, {
        type: "edit",
        details: { ...partial.details, amount: 2000 },
        reason: "Fix",
      }),
    ).toThrow();
    expect(() =>
      add(partial, {
        type: "edit",
        details: { ...partial.details, direction: "payable" },
        reason: "Fix",
      }),
    ).toThrow();
    const fixed = add(partial, {
      type: "edit",
      details: { ...partial.details, amount: 12000, reason: "Dinner and taxi" },
      reason: "Forgot taxi",
    });
    expect(fixed.remaining).toBe(9500);
    expect(fixed.events.at(-1)?.data.action.type).toBe("edit");
  });
  it("reopens a closed entry when an amount correction increases the balance", () => {
    const paid = add(fresh(), {
        type: "repayment",
        amount: 10000,
        date: "2026-12-11",
      }),
      closed = add(paid, { type: "close" });
    const fixed = add(closed, {
      type: "edit",
      details: { ...closed.details, amount: 11000 },
      reason: "Correct amount",
    });
    expect(fixed.remaining).toBe(1000);
    expect(fixed.closed).toBe(false);
    expect(fixed.events.at(-1)?.reopened).toBe(true);
  });
  it("voids an entry while retaining its repayments", () => {
    const partial = add(fresh(), {
      type: "repayment",
      amount: 2500,
      date: "2026-12-11",
    });
    const voided = add(partial, { type: "void", reason: "Duplicate" });
    expect(voided.status).toBe("Voided");
    expect(voided.remaining).toBe(0);
    expect(voided.repaid).toBe(2500);
    expect(() =>
      add(voided, { type: "edit", details: partial.details, reason: "Fix" }),
    ).toThrow();
    expect(() => add(partial, { type: "void", reason: " " })).toThrow();
  });
  it("rejects a concurrent repayment or a mismatched entry", () => {
    const start = fresh(),
      first = add(start, {
        type: "repayment",
        amount: 7000,
        date: "2026-12-11",
      });
    expect(() =>
      appendEvent(first, randomUUID(), {
        entryId: start.id,
        previousId: null,
        createdAt: details().createdAt,
        action: { type: "repayment", amount: 7000, date: "2026-12-11" },
      }),
    ).toThrow(/another device/);
    expect(() =>
      appendEvent(start, randomUUID(), {
        entryId: randomUUID(),
        previousId: null,
        createdAt: details().createdAt,
        action: { type: "close" },
      }),
    ).toThrow();
  });
  it("separates directions and overdue totals, including per-person groups", () => {
    const a = fresh(),
      b = createState(randomUUID(), {
        ...details(),
        personId: a.details.personId,
        direction: "payable",
        amount: 4000,
      });
    expect(totals([a, b], "2026-12-13")).toEqual({
      receivable: 10000,
      payable: 4000,
      overdueReceivable: 10000,
      overduePayable: 4000,
    });
    expect(isOverdue(a, "2026-12-12")).toBe(false);
    expect(isOverdue(a, "2026-12-13")).toBe(true);
    expect(
      totals([add(a, { type: "void", reason: "Duplicate" }), b]).receivable,
    ).toBe(0);
  });
  it("reconstructs immutable history by predecessor, excluding rejected offline events", () => {
    const s = fresh(),
      eventId = randomUUID();
    const rows = [
      {
        kind: "expenses" as const,
        id: s.id,
        revision: 1,
        deleted: false,
        data: s.details,
      },
      {
        kind: "expense_events" as const,
        id: eventId,
        revision: 1,
        deleted: false,
        data: {
          entryId: s.id,
          previousId: null,
          createdAt: details().createdAt,
          action: { type: "repayment", amount: 4000, date: "2026-12-11" },
        },
      },
    ];
    const rejected = {
      ...rows[1],
      id: randomUUID(),
      data: { ...rows[1].data, syncError: "Stale event" },
    };
    expect(expenseStates([rejected, ...rows.reverse()])[0].remaining).toBe(
      6000,
    );
  });
});
