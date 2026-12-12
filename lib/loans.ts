import { z } from "zod";
import { dateSchema, personSchema, today } from "./expenses";
import type { RecordRow } from "./model";

const money = z.number().int().positive().max(1_000_000_000_000);
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine(
    (v) => Number(v.slice(0, 4)) >= 1900 && Number(v.slice(0, 4)) <= 2200,
    "Use a year from 1900 to 2200",
  );
const rate = z.number().min(0).max(100);
export const loanSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    lender: z.string().trim().max(200),
    loanType: z.string().trim().min(1).max(100),
    arrangement: z.enum(["single", "combined"]),
    interestType: z.enum(["fixed", "floating"]),
    amount: money,
    annualRate: rate,
    repoRate: rate.nullable(),
    tenureMonths: z.number().int().min(1).max(600),
    startMonth: monthSchema,
    emiMode: z.enum(["calculated", "manual"]),
    manualEmi: money.nullable(),
    prepaymentReduction: z.enum(["tenure", "emi"]),
    shareMode: z.enum(["percent", "amount"]),
    shares: z
      .array(
        z
          .object({
            personId: z.uuid(),
            value: z.number().positive().max(1_000_000_000_000),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    createdAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((loan, ctx) => {
    if (loan.emiMode === "manual" && !loan.manualEmi)
      ctx.addIssue({ code: "custom", message: "Enter the manual EMI" });
    if (loan.arrangement === "single" && loan.shares.length !== 1)
      ctx.addIssue({
        code: "custom",
        message: "A single loan needs exactly one borrower",
      });
    if (loan.arrangement === "combined" && loan.shares.length < 2)
      ctx.addIssue({
        code: "custom",
        message: "A combined loan needs at least two borrowers",
      });
    if (new Set(loan.shares.map((s) => s.personId)).size !== loan.shares.length)
      ctx.addIssue({
        code: "custom",
        message: "Select each borrower only once",
      });
    const total = loan.shares.reduce((sum, s) => sum + s.value, 0);
    if (
      Math.abs(total - (loan.shareMode === "percent" ? 100 : loan.amount)) >
      0.000001
    )
      ctx.addIssue({
        code: "custom",
        message: "Shares must total 100% or the loan principal",
      });
    if (
      loan.shareMode === "amount" &&
      loan.shares.some((s) => !Number.isInteger(s.value))
    )
      ctx.addIssue({
        code: "custom",
        message: "Rupee shares must use whole paise",
      });
  });
export const loanActionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("close"),
      date: dateSchema,
      note: z.string().trim().max(1000),
    })
    .strict(),
  z.object({ type: z.literal("reopen") }).strict(),
  z
    .object({
      type: z.enum(["payment", "prepayment"]),
      personId: z.uuid(),
      amount: money,
      date: dateSchema,
      month: monthSchema,
      note: z.string().trim().max(1000),
    })
    .strict(),
  z
    .object({
      type: z.literal("rate"),
      month: monthSchema,
      annualRate: rate,
      repoRate: rate.nullable(),
      note: z.string().trim().max(1000),
    })
    .strict(),
  z
    .object({
      type: z.literal("settings"),
      prepaymentReduction: z.enum(["tenure", "emi"]),
      emiMode: z.enum(["calculated", "manual"]),
      manualEmi: money.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal("void"),
      targetId: z.uuid(),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
]);
export const loanEventSchema = z
  .object({
    loanId: z.uuid(),
    previousId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    action: loanActionSchema,
  })
  .strict();
export type Loan = z.infer<typeof loanSchema>;
export type LoanAction = z.infer<typeof loanActionSchema>;
export type LoanEvent = z.infer<typeof loanEventSchema>;
export type LoanState = {
  id: string;
  details: Loan;
  events: { id: string; data: LoanEvent }[];
  lastId: string | null;
};
export const loanSchemas = {
  loan_people: personSchema,
  loans: loanSchema,
  loan_events: loanEventSchema,
};
export const isLoanKind = (kind: string): kind is keyof typeof loanSchemas =>
  kind in loanSchemas;
export function nextMonth(month: string, offset = 1) {
  const [year, m] = month.split("-").map(Number);
  const index = year * 12 + m - 1 + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
export function monthDistance(a: string, b: string) {
  const [ay, am] = a.split("-").map(Number),
    [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + bm - am;
}
export function calculateEmi(
  principal: number,
  annualRate: number,
  months: number,
) {
  if (principal <= 0) return 0;
  const r = annualRate / 1200;
  return Math.ceil(
    r === 0
      ? principal / months
      : (principal * r) / (1 - Math.pow(1 + r, -months)),
  );
}
export function liveLoanEvents(state: LoanState) {
  const voided = new Set(
    state.events.flatMap((e) =>
      e.data.action.type === "void" ? [e.data.action.targetId] : [],
    ),
  );
  return state.events.filter(
    (e) => e.data.action.type !== "void" && !voided.has(e.id),
  );
}
export function loanClosure(state: LoanState) {
  let closure: Extract<LoanAction, { type: "close" }> | null = null;
  for (const {
    data: { action },
  } of state.events) {
    if (action.type === "close") closure = action;
    if (action.type === "reopen") closure = null;
  }
  return closure;
}
export function loanSettings(state: LoanState) {
  let { emiMode, manualEmi, prepaymentReduction } = state.details;
  for (const e of liveLoanEvents(state))
    if (e.data.action.type === "settings")
      ({ emiMode, manualEmi, prepaymentReduction } = e.data.action);
  return { emiMode, manualEmi, prepaymentReduction };
}
export type LoanMonth = {
  month: string;
  rate: number;
  emi: number;
  interest: number;
  paid: number;
  prepayment: number;
  interestPaid: number;
  principalPaid: number;
  balance: number;
  unpaidInterest: number;
  projected: boolean;
};
// shortcut: Monthly estimates omit daily bank interest and fees; add lender rules when exact statement reconciliation is needed.
export function loanLedger(
  state: LoanState,
  through = today().slice(0, 7),
  project = false,
): LoanMonth[] {
  const closure = loanClosure(state);
  if (closure) {
    through =
      through < closure.date.slice(0, 7) ? through : closure.date.slice(0, 7);
    project = false;
  }
  const loan = state.details,
    events = liveLoanEvents(state),
    settings = loanSettings(state);
  let balance = loan.amount,
    unpaidInterest = 0,
    annualRate = loan.annualRate;
  let emi =
    settings.emiMode === "manual"
      ? settings.manualEmi!
      : calculateEmi(balance, annualRate, loan.tenureMonths);
  const months: LoanMonth[] = [];
  const count = project
    ? Math.max(loan.tenureMonths, monthDistance(loan.startMonth, through) + 1) +
      1200
    : monthDistance(loan.startMonth, through) + 1;
  for (let i = 0; i < Math.min(count, 4800); i++) {
    const month = nextMonth(loan.startMonth, i),
      projected = month > through;
    const changes = events.filter(
      (e) => "month" in e.data.action && e.data.action.month === month,
    );
    const rateChange = changes
      .filter((e) => e.data.action.type === "rate")
      .at(-1)?.data.action;
    if (rateChange?.type === "rate") {
      annualRate = rateChange.annualRate;
      if (settings.emiMode === "calculated")
        emi = calculateEmi(
          balance,
          annualRate,
          Math.max(1, loan.tenureMonths - i),
        );
    }
    if (
      balance === 0 &&
      unpaidInterest === 0 &&
      !changes.some(
        (e) =>
          e.data.action.type === "payment" ||
          e.data.action.type === "prepayment",
      )
    ) {
      if (projected) break;
      continue;
    }
    const interest = Math.round((balance * annualRate) / 1200);
    unpaidInterest += interest;
    const payments = changes
      .filter((e) => e.data.action.type === "payment")
      .reduce(
        (sum, e) =>
          sum +
          (
            e.data.action as Extract<
              LoanAction,
              { type: "payment" | "prepayment" }
            >
          ).amount,
        0,
      );
    const paid = projected ? Math.min(emi, balance + unpaidInterest) : payments;
    const prepayment = changes
      .filter((e) => e.data.action.type === "prepayment")
      .reduce(
        (sum, e) =>
          sum +
          (
            e.data.action as Extract<
              LoanAction,
              { type: "payment" | "prepayment" }
            >
          ).amount,
        0,
      );
    const interestPaid = Math.min(paid, unpaidInterest);
    unpaidInterest -= interestPaid;
    const principalPaid = paid - interestPaid + prepayment;
    if (principalPaid > balance)
      throw new Error(`Payments exceed the outstanding balance in ${month}`);
    balance -= principalPaid;
    months.push({
      month,
      rate: annualRate,
      emi,
      interest,
      paid,
      prepayment,
      interestPaid,
      principalPaid,
      balance,
      unpaidInterest,
      projected,
    });
    if (prepayment && settings.prepaymentReduction === "emi")
      emi = calculateEmi(
        balance,
        annualRate,
        Math.max(1, loan.tenureMonths - i - 1),
      );
    if (projected && balance === 0 && unpaidInterest === 0) break;
    if (projected && emi <= interest && !prepayment) break;
  }
  return months;
}
export function appendLoanEvent(
  state: LoanState,
  id: string,
  value: unknown,
): LoanState {
  const data = loanEventSchema.parse(value),
    action = data.action;
  if (data.loanId !== state.id || data.previousId !== state.lastId)
    throw new Error("This loan changed on another device. Sync and retry.");
  const closure = loanClosure(state);
  if (closure && action.type !== "reopen")
    throw new Error("Reopen this loan before changing it");
  if (action.type === "reopen" && !closure)
    throw new Error("This loan is already open");
  if (action.type === "close") {
    if (
      action.date > today() ||
      action.date.slice(0, 7) < state.details.startMonth
    )
      throw new Error(
        "Choose a closing date between the first EMI month and today",
      );
    if (
      liveLoanEvents(state).some(
        ({ data: { action: a } }) =>
          ("month" in a && a.month > action.date.slice(0, 7)) ||
          ("date" in a && a.date > action.date),
      )
    )
      throw new Error("The closing date cannot precede recorded activity");
  }
  if ("month" in action && action.month < state.details.startMonth)
    throw new Error("The month cannot precede the first EMI month");
  if (action.type === "payment" || action.type === "prepayment") {
    if (!state.details.shares.some((s) => s.personId === action.personId))
      throw new Error("Select a borrower of this loan");
    if (action.date > today() || action.month > today().slice(0, 7))
      throw new Error("Record actual payments only after they happen");
    if (
      action.type === "prepayment" &&
      action.date.slice(0, 7) !== action.month
    )
      throw new Error("A prepayment belongs to its payment month");
  }
  if (action.type === "rate" && state.details.interestType !== "floating")
    throw new Error("Rate changes apply to floating loans");
  if (action.type === "rate" && action.month > today().slice(0, 7))
    throw new Error("Record rate changes when they take effect");
  if (
    action.type === "settings" &&
    action.emiMode === "manual" &&
    !action.manualEmi
  )
    throw new Error("Enter the manual EMI");
  if (
    action.type === "void" &&
    !liveLoanEvents(state).some(
      (e) =>
        e.id === action.targetId &&
        (e.data.action.type === "payment" ||
          e.data.action.type === "prepayment" ||
          e.data.action.type === "rate"),
    )
  )
    throw new Error("Select an active payment or rate change");
  const next = {
    ...state,
    lastId: id,
    events: [...state.events, { id, data }],
  };
  const through = liveLoanEvents(next).reduce(
    (m, e) =>
      "month" in e.data.action && e.data.action.month > m
        ? e.data.action.month
        : m,
    today().slice(0, 7),
  );
  loanLedger(next, through);
  return next;
}
export function loanStates(rows: RecordRow[]): LoanState[] {
  return rows
    .filter((r) => r.kind === "loans" && !r.deleted && !r.data.syncError)
    .map((row) => {
      let state: LoanState = {
        id: row.id,
        details: loanSchema.parse(row.data),
        events: [],
        lastId: null,
      };
      const events = rows.filter(
        (r) =>
          r.kind === "loan_events" &&
          !r.deleted &&
          !r.data.syncError &&
          r.data.loanId === row.id,
      );
      const visited = new Set<string>();
      while (true) {
        const event = events.find(
          (e) => e.data.previousId === state.lastId && !visited.has(e.id),
        );
        if (!event) break;
        visited.add(event.id);
        state = {
          ...state,
          lastId: event.id,
          events: [
            ...state.events,
            { id: event.id, data: loanEventSchema.parse(event.data) },
          ],
        };
      }
      return state;
    });
}
export function validateLoanRecord(
  kind: keyof typeof loanSchemas,
  id: string,
  data: RecordRow["data"],
  rows: RecordRow[],
) {
  loanSchemas[kind].parse(data);
  if (
    kind === "loan_people" &&
    rows.some(
      (r) =>
        r.kind === kind &&
        !r.deleted &&
        !r.data.syncError &&
        String(r.data.name).trim().toLowerCase() ===
          String(data.name).trim().toLowerCase(),
    )
  )
    throw new Error("This loan person already exists");
  if (kind === "loans") {
    const loan = loanSchema.parse(data);
    if (
      loan.shares.some(
        (s) =>
          !rows.some(
            (r) =>
              r.kind === "loan_people" &&
              r.id === s.personId &&
              !r.deleted &&
              !r.data.syncError,
          ),
      )
    )
      throw new Error("Select saved loan people");
  }
  if (kind === "loan_events") {
    const state = loanStates(rows).find((s) => s.id === data.loanId);
    if (!state) throw new Error("Loan unavailable. Sync and retry.");
    appendLoanEvent(state, id, data);
  }
}
