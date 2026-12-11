import { z } from "zod";
import type { RecordRow } from "./model";

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
  }, "Invalid calendar date");
const money = z.number().int().positive().max(1_000_000_000_000);
export const personSchema = z
  .object({ name: z.string().trim().min(1).max(200) })
  .strict();
export const expenseSchema = z
  .object({
    personId: z.uuid(),
    direction: z.enum(["receivable", "payable"]),
    amount: money,
    reason: z.string().trim().min(1).max(1000),
    date: dateSchema,
    dueDate: dateSchema.nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export const eventSchema = z
  .object({
    entryId: z.uuid(),
    previousId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    action: z.discriminatedUnion("type", [
      z
        .object({
          type: z.literal("edit"),
          details: expenseSchema,
          reason: z.string().trim().min(1).max(1000),
        })
        .strict(),
      z
        .object({
          type: z.literal("repayment"),
          amount: money,
          date: dateSchema,
        })
        .strict(),
      z
        .object({
          type: z.literal("void-repayment"),
          targetId: z.uuid(),
          reason: z.string().trim().min(1).max(1000),
        })
        .strict(),
      z
        .object({
          type: z.literal("void"),
          reason: z.string().trim().min(1).max(1000),
        })
        .strict(),
      z.object({ type: z.literal("close") }).strict(),
    ]),
  })
  .strict();
export type ExpenseDetails = z.infer<typeof expenseSchema>;
export type ExpenseEvent = z.infer<typeof eventSchema>;
export type ExpenseAction = ExpenseEvent["action"];
export type LedgerEvent = {
  id: string;
  data: ExpenseEvent;
  reopened?: boolean;
};
export type ExpenseState = {
  id: string;
  details: ExpenseDetails;
  events: LedgerEvent[];
  lastId: string | null;
  repayments: { id: string; amount: number; date: string; voided: boolean }[];
  repaid: number;
  remaining: number;
  closed: boolean;
  voided: boolean;
  status: "Open" | "Partially repaid" | "Repaid" | "Closed" | "Voided";
};
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function parseMoney(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim()))
    throw new Error("Enter a positive amount with at most two decimal places");
  const [whole, fraction = ""] = value.trim().split(".");
  return money.parse(Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
}
export const formatMoney = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    amount / 100,
  );
export function createState(id: string, details: unknown): ExpenseState {
  const parsed = expenseSchema.parse(details);
  return {
    id,
    details: parsed,
    events: [],
    lastId: null,
    repayments: [],
    repaid: 0,
    remaining: parsed.amount,
    closed: false,
    voided: false,
    status: "Open",
  };
}
export function appendEvent(
  state: ExpenseState,
  id: string,
  value: unknown,
): ExpenseState {
  const data = eventSchema.parse(value);
  if (data.entryId !== state.id || data.previousId !== state.lastId)
    throw new Error(
      "This entry changed on another device. Review its history and retry the change.",
    );
  if (state.voided) throw new Error("A voided entry cannot be changed");
  const next: ExpenseState = {
    ...state,
    repayments: state.repayments.map((r) => ({ ...r })),
    events: [...state.events],
  };
  const a = data.action;
  if (a.type === "edit") {
    if (a.details.createdAt !== state.details.createdAt)
      throw new Error("Creation time cannot be changed");
    if (a.details.amount < state.repaid)
      throw new Error(
        "Amount cannot be less than repayments already received or paid",
      );
    if (state.repaid > 0 && a.details.direction !== state.details.direction)
      throw new Error("Void repayments before changing direction");
    next.details = a.details;
  } else if (a.type === "repayment") {
    if (state.closed || a.amount > state.remaining)
      throw new Error(
        "Repayment exceeds the remaining balance or the entry is closed",
      );
    next.repayments.push({ id, amount: a.amount, date: a.date, voided: false });
  } else if (a.type === "void-repayment") {
    const target = next.repayments.find(
      (r) => r.id === a.targetId && !r.voided,
    );
    if (!target) throw new Error("Repayment is unavailable or already voided");
    target.voided = true;
  } else if (a.type === "void") next.voided = true;
  else {
    if (state.remaining !== 0 || state.closed)
      throw new Error("Only a fully repaid, open entry can be closed");
    next.closed = true;
  }
  next.repaid = next.repayments
    .filter((r) => !r.voided)
    .reduce((sum, r) => sum + r.amount, 0);
  next.remaining = next.voided ? 0 : next.details.amount - next.repaid;
  const reopened = next.closed && next.remaining > 0;
  if (reopened) next.closed = false;
  next.status = next.voided
    ? "Voided"
    : next.closed
      ? "Closed"
      : next.remaining === 0
        ? "Repaid"
        : next.repaid > 0
          ? "Partially repaid"
          : "Open";
  next.lastId = id;
  next.events.push({ id, data, reopened });
  return next;
}
export function expenseStates(rows: RecordRow[]) {
  return rows
    .filter((r) => r.kind === "expenses" && !r.deleted && !r.data.syncError)
    .map((row) => {
      let state = createState(row.id, row.data);
      const events = rows.filter(
        (r) =>
          r.kind === "expense_events" &&
          !r.deleted &&
          !r.data.syncError &&
          r.data.entryId === row.id,
      );
      const visited = new Set<string>();
      while (true) {
        const event = events.find(
          (r) => r.data.previousId === state.lastId && !visited.has(r.id),
        );
        if (!event) break;
        visited.add(event.id);
        state = appendEvent(state, event.id, event.data);
      }
      return state;
    });
}
export function isOverdue(state: ExpenseState, date = today()) {
  return (
    state.remaining > 0 &&
    !!state.details.dueDate &&
    state.details.dueDate < date
  );
}
export function totals(states: ExpenseState[], date = today()) {
  return states.reduce(
    (sum, s) => {
      sum[s.details.direction] += s.remaining;
      if (isOverdue(s, date))
        sum[
          s.details.direction === "receivable"
            ? "overdueReceivable"
            : "overduePayable"
        ] += s.remaining;
      return sum;
    },
    { receivable: 0, payable: 0, overdueReceivable: 0, overduePayable: 0 },
  );
}
