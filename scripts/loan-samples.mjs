import { createHash } from "node:crypto";
import {
  loanSchema,
  loanLedger,
  appendLoanEvent,
  nextMonth,
} from "../lib/loans.ts";

export const SAMPLE_AS_OF = "2026-12-12";
export const SAMPLE_HISTORY_END = "2026-11";
export const sampleId = (owner, key) => {
  const hex = createHash("sha256")
    .update(`${owner}:sample-loans-v1:${key}`)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const rupees = (value) => Math.round(value * 100);

// Fictional rate paths demonstrate resets; these are not historical RBI/lender rates.
export const loanScenarios = [
  {
    key: "home-floating",
    name: "Sample · Home · 25-year floating",
    loanType: "Home",
    lender: "Sample Housing Bank",
    amount: 6000000,
    annualRate: 9.25,
    repoRate: 6.75,
    tenureMonths: 300,
    startMonth: "2016-01",
    emiMode: "calculated",
    interestType: "floating",
    shares: [60, 40],
    rates: {
      "2017-04": [8.65, 6.25],
      "2019-10": [8.15, 5.15],
      "2020-07": [7.1, 4],
      "2022-10": [8.6, 5.9],
      "2023-04": [9.1, 6.5],
      "2025-07": [8.35, 5.5],
      "2026-04": [7.95, 5.25],
    },
    prepayments: {
      "2019-12": [[0, 100000]],
      "2021-03": [[1, 200000]],
      "2024-09": [
        [0, 100000],
        [1, 200000],
      ],
    },
  },
  {
    key: "education-fixed",
    name: "Sample · Education · 10-year fixed",
    loanType: "Education",
    lender: "Sample Education Bank",
    amount: 800000,
    annualRate: 10.5,
    tenureMonths: 120,
    startMonth: "2018-01",
    emiMode: "manual",
    manualEmi: 11000,
    shares: [100],
    prepayments: { "2021-06": [[0, 25000]] },
  },
  {
    key: "vehicle-shared",
    name: "Sample · Car · Shared rupee shares",
    loanType: "Vehicle",
    lender: "Sample Auto Finance",
    amount: 1200000,
    annualRate: 9.25,
    tenureMonths: 60,
    startMonth: "2024-01",
    emiMode: "manual",
    manualEmi: 25000,
    shareMode: "amount",
    shares: [700000, 500000],
    prepaymentReduction: "emi",
    prepayments: { "2025-06": [[1, 75000]] },
  },
  {
    key: "personal-short",
    name: "Sample · Personal · 12-month paid off",
    loanType: "Personal",
    lender: "Sample Personal Finance",
    amount: 120000,
    annualRate: 11.5,
    tenureMonths: 12,
    startMonth: "2026-01",
    emiMode: "calculated",
    shares: [100],
    prepayments: { "2026-08": [[0, 15000]] },
  },
  {
    key: "family-zero",
    name: "Sample · Family · Six-month zero interest",
    loanType: "Family",
    lender: "Sample Family Fund",
    amount: 60000,
    annualRate: 0,
    tenureMonths: 6,
    startMonth: "2026-06",
    emiMode: "calculated",
    shares: [50, 30, 20],
  },
  {
    key: "renovation-floating",
    name: "Sample · Renovation · Rates and corrections",
    loanType: "Renovation",
    lender: "Sample Renovation Bank",
    amount: 1000000,
    annualRate: 10,
    repoRate: 6,
    tenureMonths: 84,
    startMonth: "2023-01",
    emiMode: "calculated",
    interestType: "floating",
    shares: [100],
    prepaymentReduction: "emi",
    rates: {
      "2024-01": [11, 6.5],
      "2025-04": [9.2, 5.5],
      "2026-01": [8.75, 5.25],
    },
    prepayments: { "2025-09": [[0, 60000]] },
    missed: "2024-02",
    partial: "2024-03",
    catchup: "2024-04",
    correction: "2025-06",
  },
  {
    key: "bridge-active",
    name: "Sample · Bridge · Active short term",
    loanType: "Family bridge",
    lender: "Sample Family Fund",
    amount: 240000,
    annualRate: 0,
    tenureMonths: 18,
    startMonth: "2026-07",
    emiMode: "manual",
    manualEmi: 15000,
    shareMode: "amount",
    shares: [144000, 96000],
    currentPartial: true,
  },
];

export function buildLoanSamples(owner) {
  const records = [];
  const add = (kind, key, data) => {
    const id = sampleId(owner, key);
    records.push({ id, kind, revision: 1, deleted: false, data });
    return id;
  };
  const people = ["Sample · Me", "Sample · Partner", "Sample · Parent"].map(
    (name, i) => add("loan_people", `person-${i}`, { name }),
  );
  for (const scenario of loanScenarios) {
    const details = loanSchema.parse({
      name: scenario.name,
      loanType: scenario.loanType,
      lender: scenario.lender,
      arrangement: scenario.shares.length === 1 ? "single" : "combined",
      interestType: scenario.interestType || "fixed",
      amount: rupees(scenario.amount),
      annualRate: scenario.annualRate,
      repoRate: scenario.repoRate ?? null,
      tenureMonths: scenario.tenureMonths,
      startMonth: scenario.startMonth,
      emiMode: scenario.emiMode,
      manualEmi: scenario.manualEmi ? rupees(scenario.manualEmi) : null,
      prepaymentReduction: scenario.prepaymentReduction || "tenure",
      shareMode: scenario.shareMode || "percent",
      shares: scenario.shares.map((value, i) => ({
        personId: people[i],
        value: scenario.shareMode === "amount" ? rupees(value) : value,
      })),
      createdAt: `${scenario.startMonth}-01T00:00:00.000Z`,
    });
    const id = add("loans", scenario.key, details);
    let state = { id, details, events: [], lastId: null };
    function event(key, action, month, day = "05") {
      const data = {
        loanId: id,
        previousId: state.lastId,
        createdAt: `${month}-${day}T12:00:00.000Z`,
        action,
      };
      const eventId = sampleId(owner, `${scenario.key}-${key}`);
      state = appendLoanEvent(state, eventId, data);
      add("loan_events", `${scenario.key}-${key}`, data);
      return eventId;
    }
    function contribution(month, amount, note) {
      let remaining = amount;
      details.shares.forEach((share, i) => {
        const ratio =
          details.shareMode === "percent"
            ? share.value / 100
            : share.value / details.amount;
        const value =
          i === details.shares.length - 1
            ? remaining
            : Math.min(remaining, Math.round(amount * ratio));
        remaining -= value;
        if (value)
          event(
            `${month}-emi-${i}`,
            {
              type: "payment",
              personId: share.personId,
              amount: value,
              date: `${month}-05`,
              month,
              note,
            },
            month,
          );
      });
    }
    for (
      let month = scenario.startMonth;
      month <= SAMPLE_HISTORY_END;
      month = nextMonth(month)
    ) {
      if (scenario.rates?.[month]) {
        const [annualRate, repoRate] = scenario.rates[month];
        event(
          `${month}-rate`,
          {
            type: "rate",
            month,
            annualRate,
            repoRate,
            note: "Fictional sample lender reset; not a historical policy rate.",
          },
          month,
          "01",
        );
      }
      const opening = loanLedger(state, month).at(-1);
      if (!opening || (opening.balance === 0 && opening.unpaidInterest === 0))
        continue;
      if (month === scenario.correction) {
        const wrong = event(
          `${month}-mistake`,
          {
            type: "payment",
            personId: people[0],
            amount: rupees(500),
            date: `${month}-03`,
            month,
            note: "Sample duplicate payment, subsequently voided.",
          },
          month,
          "03",
        );
        event(
          `${month}-void`,
          {
            type: "void",
            targetId: wrong,
            reason:
              "Sample correction: duplicate bank entry; keep the actual EMI below.",
          },
          month,
          "04",
        );
      }
      let amount = Math.min(
        opening.emi,
        opening.balance + opening.unpaidInterest,
      );
      if (month === scenario.missed) amount = 0;
      if (month === scenario.partial) amount = Math.floor(amount / 2);
      if (month === scenario.catchup)
        amount = Math.min(
          opening.emi + Math.max(0, opening.unpaidInterest - opening.interest),
          opening.balance + opening.unpaidInterest,
        );
      if (amount)
        contribution(
          month,
          amount,
          month === scenario.partial
            ? "Sample partial EMI; arrears carried forward."
            : month === scenario.catchup
              ? "Sample regular EMI plus unpaid-interest catch-up."
              : "Sample monthly EMI contribution.",
        );
      for (const [payer, value] of scenario.prepayments?.[month] || []) {
        const balance = loanLedger(state, month).at(-1)?.balance || 0;
        const amount = Math.min(rupees(value), balance);
        if (amount)
          event(
            `${month}-prepayment-${payer}`,
            {
              type: "prepayment",
              personId: people[payer],
              amount,
              date: `${month}-20`,
              month,
              note: "Sample principal prepayment from savings.",
            },
            month,
            "20",
          );
      }
    }
    if (scenario.currentPartial) {
      const month = SAMPLE_AS_OF.slice(0, 7);
      event(
        `${month}-partial`,
        {
          type: "payment",
          personId: people[0],
          amount: rupees(9000),
          date: `${month}-05`,
          month,
          note: "Sample current-month contribution from one borrower; partner contribution remains pending.",
        },
        month,
      );
    }
  }
  return records;
}
