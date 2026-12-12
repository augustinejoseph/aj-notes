"use client";
import { useState } from "react";
import type { RecordRow } from "@/lib/model";
import {
  loanStates,
  loanClosure,
  loanLedger,
  loanSettings,
  liveLoanEvents,
  loanSchema,
  calculateEmi,
  type Loan,
  type LoanAction,
  type LoanState,
} from "@/lib/loans";
import { formatMoney, parseMoney, today } from "@/lib/expenses";
import * as local from "@/lib/local";
import { Modal } from "./modal";
import { InputDialog } from "./input-dialog";
import { Dropdown } from "./dropdown";
import { LoanCharts } from "./loan-charts";
import { ActionIcon } from "./action-icon";
import { Menu, MantineProvider } from "@mantine/core";

type Form = "create" | "payment" | "prepayment" | "rate" | "settings";
const text = (data: FormData, key: string) => String(data.get(key) || "");
const number = (data: FormData, key: string) => Number(text(data, key));
const actionLabel = (action: LoanAction) =>
  action.type === "payment"
    ? "EMI payment"
    : action.type === "prepayment"
      ? "Principal prepayment"
      : action.type === "rate"
        ? "Interest rate change"
        : action.type === "settings"
          ? "Loan settings"
          : action.type === "close"
            ? "Loan closed"
            : action.type === "reopen"
              ? "Loan reopened"
              : "Correction";

export default function Loans({
  rows,
  reload,
  selected,
  setSelected,
}: {
  rows: RecordRow[];
  reload: () => Promise<void>;
  selected: string | null;
  setSelected: (id: string | null) => void;
}) {
  const [form, setForm] = useState<Form | null>(null),
    [addPerson, setAddPerson] = useState(false),
    [voidId, setVoidId] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const states = loanStates(rows),
    people = rows
      .filter(
        (r) => r.kind === "loan_people" && !r.deleted && !r.data.syncError,
      )
      .sort((a, b) => String(a.data.name).localeCompare(String(b.data.name)));
  const state = states.find((s) => s.id === selected);
  const closure = state ? loanClosure(state) : null;
  const name = (id: string) =>
    String(people.find((p) => p.id === id)?.data.name || "Person unavailable");
  const ledger = state ? loanLedger(state) : [],
    forecast = state
      ? loanLedger(state, today().slice(0, 7), true).filter((m) => m.projected)
      : [];
  const last = ledger.at(-1),
    balance = last?.balance ?? state?.details.amount ?? 0,
    unpaid = last?.unpaidInterest ?? 0;
  const interestPaid = ledger.reduce((sum, m) => sum + m.interestPaid, 0),
    principalPaid = ledger.reduce((sum, m) => sum + m.principalPaid, 0);
  const payments = state
    ? liveLoanEvents(state).filter(
        (e) =>
          e.data.action.type === "payment" ||
          e.data.action.type === "prepayment",
      )
    : [];
  const settings = state ? loanSettings(state) : null;
  const emi =
    closure || (balance === 0 && unpaid === 0)
      ? 0
      : (forecast[0]?.emi ??
        last?.emi ??
        (state
          ? settings?.emiMode === "manual"
            ? settings.manualEmi!
            : calculateEmi(
                balance,
                state.details.annualRate,
                state.details.tenureMonths,
              )
          : 0));
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await reload();
      setForm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function addEvent(action: LoanAction) {
    if (!state) return;
    await local.saveFinancial([
      {
        kind: "loan_events",
        id: crypto.randomUUID(),
        data: {
          loanId: state.id,
          previousId: state.lastId,
          createdAt: new Date().toISOString(),
          action,
        },
      },
    ]);
  }
  const rejected = rows.filter(
    (r) =>
      r.kind.startsWith("loan") &&
      r.data.syncError &&
      !r.data.rejectionDismissed,
  );
  return (
    <section className="expenses loans" aria-label="Loans">
      {state ? (
        <header className="loan-detail-header">
          <button aria-label="Back to loans" onClick={() => setSelected(null)}>
            <ActionIcon name="back" />
          </button>
          <h1>{state.details.name}</h1>
          <MantineProvider>
            <Menu position="bottom-end" withinPortal={false}>
              <Menu.Target>
                <button aria-label="Loan actions" title="Loan actions">
                  <span aria-hidden="true">＋</span>
                </button>
              </Menu.Target>
              <Menu.Dropdown>
                {closure ? (
                  <Menu.Item
                    onClick={() => run(() => addEvent({ type: "reopen" }))}
                  >
                    Reopen loan
                  </Menu.Item>
                ) : (
                  <>
                    <Menu.Item onClick={() => setAddPerson(true)}>
                      Add person
                    </Menu.Item>
                    <Menu.Item
                      onClick={() => {
                        setError("");
                        setForm("payment");
                      }}
                    >
                      EMI payment
                    </Menu.Item>
                    <Menu.Item
                      onClick={() => {
                        setError("");
                        setForm("prepayment");
                      }}
                    >
                      Principal prepayment
                    </Menu.Item>
                    {state.details.interestType === "floating" && (
                      <Menu.Item
                        onClick={() => {
                          setError("");
                          setForm("rate");
                        }}
                      >
                        Rate / repo adjustment
                      </Menu.Item>
                    )}
                    <Menu.Divider />
                    <Menu.Item
                      onClick={() => {
                        setError("");
                        setForm("settings");
                      }}
                    >
                      Loan settings
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item onClick={() => setClosing(true)}>
                      Close loan
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          </MantineProvider>
        </header>
      ) : (
        <button
          className="floating-add"
          aria-label="Add loan"
          title="Add loan"
          onClick={() => {
            setError("");
            setForm("create");
          }}
        >
          <span aria-hidden="true">＋</span>
        </button>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {rejected.length > 0 && (
        <div className="notice" role="alert">
          <strong>These loan changes did not sync.</strong>
          <p>Sync, review the saved loan, and re-enter any rejected changes.</p>
          {rejected.map((r) => (
            <p key={r.id}>
              {String(
                r.data.name ||
                  (r.data.action as LoanAction | undefined)?.type ||
                  "Loan person",
              )}
              : {String(r.data.syncError)}
            </p>
          ))}
        </div>
      )}
      {!state ? (
        <>
          {!states.length && (
            <p className="empty-list">
              No loans yet. Add your first loan to get started.
            </p>
          )}
          <div className="loan-cards">
            {states.map((s) => {
              const months = loanLedger(s),
                end = months.at(-1);
              return (
                <button
                  className="loan-card"
                  key={s.id}
                  onClick={() => setSelected(s.id)}
                >
                  <span className="loan-card-heading">
                    <ActionIcon name="loan" />
                    <strong>{s.details.name}</strong>
                    {loanClosure(s) && (
                      <small className="loan-status">Closed</small>
                    )}
                  </span>
                  <span>
                    {s.details.loanType} ·{" "}
                    {s.details.arrangement === "single" ? "Single" : "Combined"}{" "}
                    · {s.details.interestType}
                  </span>
                  <span>{s.details.lender || "No lender specified"}</span>
                  <b>{formatMoney(end?.balance ?? s.details.amount)}</b>
                  <small>
                    Outstanding principal · Original{" "}
                    {formatMoney(s.details.amount)}
                  </small>
                </button>
              );
            })}
          </div>
          <details className="loan-people">
            <summary>Loan people ({people.length})</summary>
            <div className="loan-people-heading">
              <span>Borrowers for your loans</span>
              <button onClick={() => setAddPerson(true)}>
                <ActionIcon name="person" /> Add person
              </button>
            </div>
            {people.length ? (
              <ul className="loan-people-list">
                {people.map((p) => (
                  <li key={p.id}>
                    <span className="person-avatar" aria-hidden="true">
                      {String(p.data.name).slice(0, 1).toUpperCase()}
                    </span>
                    <span>{String(p.data.name)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="loan-subtitle">
                No people yet. Add a borrower to get started.
              </p>
            )}
          </details>
        </>
      ) : (
        <>
          {closure && (
            <p className="loan-closed" role="status">
              Closed · {closure.date}
              {closure.note && ` · ${closure.note}`}
              <small>
                Recorded balances and payment history are preserved.
              </small>
            </p>
          )}
          <p className="loan-subtitle">
            {[
              state.details.lender,
              state.details.loanType,
              state.details.interestType,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <details className="loan-terms">
            <summary>Loan terms</summary>
            <p>
              Original principal {formatMoney(state.details.amount)} · First EMI{" "}
              {state.details.startMonth} · Original tenure{" "}
              {state.details.tenureMonths} months · Rate{" "}
              {last?.rate ?? state.details.annualRate}% p.a.
            </p>
            {state.details.repoRate !== null && (
              <p>
                Original reference repo {state.details.repoRate}% · Original
                spread{" "}
                {(state.details.annualRate - state.details.repoRate).toFixed(2)}
                %. Rate adjustments are listed in history.
              </p>
            )}
          </details>
          <div className="expense-totals loan-totals">
            <div className="money-card">
              <span className="money-card-label">
                <ActionIcon name="loan" />
                Outstanding principal
              </span>
              <strong>{formatMoney(balance)}</strong>
              <small>Unpaid interest {formatMoney(unpaid)}</small>
            </div>
            <div className="money-card">
              <span className="money-card-label">
                <ActionIcon name="principal" />
                Principal paid
              </span>
              <strong>{formatMoney(principalPaid)}</strong>
              <small>
                Includes prepayments{" "}
                {formatMoney(ledger.reduce((sum, m) => sum + m.prepayment, 0))}
              </small>
            </div>
            <div className="money-card">
              <span className="money-card-label">
                <ActionIcon name="interest" />
                Interest paid
              </span>
              <strong>{formatMoney(interestPaid)}</strong>
              <small>
                Interest accrued{" "}
                {formatMoney(ledger.reduce((sum, m) => sum + m.interest, 0))}
              </small>
            </div>
            <div className="money-card">
              <span className="money-card-label">
                <ActionIcon name="calendar" />
                Next EMI
              </span>
              <strong>{formatMoney(emi)}</strong>
              <small>
                {settings?.emiMode === "manual" ? "Manual" : "Calculated"} ·
                Prepayments reduce{" "}
                {settings?.prepaymentReduction === "emi" ? "EMI" : "tenure"}
              </small>
            </div>
          </div>
          <LoanCharts
            amount={state.details.amount}
            startMonth={state.details.startMonth}
            ledger={ledger}
            forecast={forecast}
          />
          <details className="loan-method">
            <summary>How estimates work</summary>
            <p className="loan-estimate">
              Monthly estimate: interest is charged on the opening principal;
              EMI contributions pay accrued interest first; prepayments reduce
              principal after that month’s interest. Missing interest carries
              forward without compounding. No daily interest, fees or late
              penalties. Payments are assigned to the EMI month you choose.
              Current month is included. Future months assume the projected EMI
              is fully paid.
            </p>
          </details>
          <h3>Contributions</h3>
          <div className="loan-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Borrower</th>
                  <th>Share</th>
                  <th>Next EMI share</th>
                  <th>EMI contributions</th>
                  <th>Principal prepayments</th>
                  <th>Total paid</th>
                </tr>
              </thead>
              <tbody>
                {state.details.shares.map((s) => {
                  const ratio =
                    state.details.shareMode === "percent"
                      ? s.value / 100
                      : s.value / state.details.amount;
                  const amounts = (type: "payment" | "prepayment") =>
                    payments.reduce((sum, e) => {
                      const a = e.data.action;
                      return (
                        sum +
                        (a.type === type && a.personId === s.personId
                          ? a.amount
                          : 0)
                      );
                    }, 0);
                  return (
                    <tr key={s.personId}>
                      <th>{name(s.personId)}</th>
                      <td>
                        {state.details.shareMode === "percent"
                          ? `${s.value}%`
                          : formatMoney(s.value)}
                      </td>
                      <td>{formatMoney(Math.round(emi * ratio))}</td>
                      <td>{formatMoney(amounts("payment"))}</td>
                      <td>{formatMoney(amounts("prepayment"))}</td>
                      <td>
                        {formatMoney(
                          amounts("payment") + amounts("prepayment"),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3>Monthly ledger</h3>
          <div className="loan-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>EMI month</th>
                  <th>Rate</th>
                  <th>Interest accrued</th>
                  <th>EMI paid</th>
                  <th>Prepaid</th>
                  <th>Interest paid</th>
                  <th>Principal paid</th>
                  <th>Principal left</th>
                  <th>Who paid</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((m) => (
                  <tr key={m.month}>
                    <th>{m.month}</th>
                    <td>{m.rate}%</td>
                    <td>{formatMoney(m.interest)}</td>
                    <td>{formatMoney(m.paid)}</td>
                    <td>{formatMoney(m.prepayment)}</td>
                    <td>{formatMoney(m.interestPaid)}</td>
                    <td>{formatMoney(m.principalPaid)}</td>
                    <td>{formatMoney(m.balance)}</td>
                    <td>
                      {payments
                        .filter(
                          (e) =>
                            "month" in e.data.action &&
                            e.data.action.month === m.month,
                        )
                        .map((e) => {
                          const a = e.data.action;
                          return (
                            (a.type === "payment" ||
                              a.type === "prepayment") && (
                              <div key={e.id}>
                                {name(a.personId)}: {formatMoney(a.amount)}
                                {a.type === "prepayment" ? " (prepayment)" : ""}
                              </div>
                            )
                          );
                        })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Payoff projection</h3>
          {closure ? (
            <p>Loan closed on {closure.date}. Projections are stopped.</p>
          ) : balance === 0 && unpaid === 0 ? (
            <p>Fully paid.</p>
          ) : forecast.at(-1)?.balance === 0 &&
            forecast.at(-1)?.unpaidInterest === 0 ? (
            <p>
              Estimated payoff: <strong>{forecast.at(-1)?.month}</strong> (
              {forecast.length} more months). Future interest:{" "}
              <strong>
                {formatMoney(forecast.reduce((sum, m) => sum + m.interest, 0))}
              </strong>
              . Total interest including history:{" "}
              {formatMoney(
                interestPaid +
                  unpaid +
                  forecast.reduce((sum, m) => sum + m.interest, 0),
              )}
              .
            </p>
          ) : (
            <p role="status">
              The current EMI does not repay this loan within the projection
              limit. Increase the EMI or record a principal prepayment.
            </p>
          )}
          <details>
            <summary>View projected monthly schedule</summary>
            <div className="loan-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>EMI</th>
                    <th>Interest</th>
                    <th>Principal paid</th>
                    <th>Principal left</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.map((m) => (
                    <tr key={m.month}>
                      <th>{m.month}</th>
                      <td>{formatMoney(m.paid)}</td>
                      <td>{formatMoney(m.interest)}</td>
                      <td>{formatMoney(m.principalPaid)}</td>
                      <td>{formatMoney(m.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details className="loan-history">
            <summary>Payment and rate history</summary>
            {state.events.map((e) => {
              const a = e.data.action,
                live = liveLoanEvents(state).some((item) => item.id === e.id);
              return (
                <div key={e.id}>
                  <strong>{actionLabel(a)}</strong>
                  {"month" in a && <> · {a.month}</>}
                  {(a.type === "payment" || a.type === "prepayment") && (
                    <p>
                      {name(a.personId)} · {formatMoney(a.amount)} · Paid{" "}
                      {a.date} · {a.note}
                    </p>
                  )}
                  {a.type === "rate" && (
                    <p>
                      Applied annual rate {a.annualRate}%
                      {a.repoRate !== null
                        ? ` · Reference repo ${a.repoRate}% · Spread ${(a.annualRate - a.repoRate).toFixed(2)}%`
                        : ""}{" "}
                      · {a.note}
                    </p>
                  )}
                  {a.type === "settings" && (
                    <p>
                      {a.emiMode === "manual"
                        ? `Manual EMI ${formatMoney(a.manualEmi!)}`
                        : "Calculated EMI"}{" "}
                      · Prepayments reduce {a.prepaymentReduction}
                    </p>
                  )}
                  {a.type === "close" && (
                    <p>
                      {a.date} · {a.note}
                    </p>
                  )}
                  {a.type === "void" && <p>{a.reason}</p>}
                  {!closure &&
                    (a.type === "payment" ||
                      a.type === "prepayment" ||
                      a.type === "rate") &&
                    (live ? (
                      <button onClick={() => setVoidId(e.id)}>
                        Void / correct
                      </button>
                    ) : (
                      <small>Voided</small>
                    ))}
                </div>
              );
            })}
          </details>
        </>
      )}
      <Modal
        open={form !== null}
        title={
          form === "create"
            ? "Add loan"
            : form === "settings"
              ? "Loan settings"
              : form === "rate"
                ? "Rate / repo adjustment"
                : form === "prepayment"
                  ? "Principal prepayment"
                  : "EMI payment"
        }
        close={() => {
          if (!busy) setForm(null);
        }}
        className="loan-modal"
      >
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        {form === "create" ? (
          <NewLoan
            people={people}
            busy={busy}
            addPerson={() => setAddPerson(true)}
            submit={(loan) =>
              run(async () => {
                const id = crypto.randomUUID();
                await local.saveFinancial([{ kind: "loans", id, data: loan }]);
                setSelected(id);
              })
            }
          />
        ) : (
          form &&
          state && (
            <LoanEntry
              key={`${form}-${state.id}`}
              type={form}
              state={state}
              people={people}
              emi={emi}
              busy={busy}
              submit={(action) => run(() => addEvent(action))}
            />
          )
        )}
      </Modal>
      {addPerson && (
        <InputDialog
          title="Add loan person"
          label="Name"
          maxLength={200}
          close={() => setAddPerson(false)}
          action={async (name) => {
            await local.saveFinancial([
              { kind: "loan_people", id: crypto.randomUUID(), data: { name } },
            ]);
            await reload();
          }}
        />
      )}
      {closing && state && (
        <Modal
          title="Close loan"
          className="loan-modal"
          close={() => {
            if (!busy) setClosing(false);
          }}
        >
          <p>
            Close this loan and stop projections. Its recorded balance and
            payment history will be preserved.
          </p>
          <form
            className="loan-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              try {
                await addEvent({
                  type: "close",
                  date: text(data, "date"),
                  note: text(data, "note"),
                });
                await reload();
                setClosing(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Closing date
                <input
                  type="date"
                  name="date"
                  min={`${state.details.startMonth}-01`}
                  max={today()}
                  defaultValue={today()}
                  required
                />
              </label>
              <label>
                Note (optional)
                <input name="note" maxLength={1000} />
              </label>
              {error && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="primary">
                {busy ? "Closing…" : "Close loan"}
              </button>
            </fieldset>
          </form>
        </Modal>
      )}
      {voidId && (
        <InputDialog
          title="Void entry"
          label="Reason (add a replacement entry afterwards)"
          maxLength={1000}
          close={() => setVoidId(null)}
          action={async (reason) => {
            await addEvent({ type: "void", targetId: voidId, reason });
            await reload();
            setVoidId(null);
          }}
        />
      )}
    </section>
  );
}

function NewLoan({
  people,
  busy,
  addPerson,
  submit,
}: {
  people: RecordRow[];
  busy: boolean;
  addPerson: () => void;
  submit: (loan: Loan) => Promise<void>;
}) {
  const [arrangement, setArrangement] = useState("single"),
    [interestType, setInterestType] = useState("fixed"),
    [mode, setMode] = useState("calculated"),
    [shareMode, setShareMode] = useState("percent"),
    [borrowers, setBorrowers] = useState<string[]>([]),
    [error, setError] = useState("");
  const [amount, setAmount] = useState(""),
    [annualRate, setAnnualRate] = useState(""),
    [tenure, setTenure] = useState("");
  let preview = "Enter amount, interest rate and tenure";
  try {
    if (annualRate !== "" && Number(annualRate) >= 0 && Number(tenure) > 0)
      preview = formatMoney(
        calculateEmi(parseMoney(amount), Number(annualRate), Number(tenure)),
      );
  } catch {}
  return (
    <form
      className="loan-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        try {
          const f = new FormData(e.currentTarget);
          const loan = loanSchema.parse({
            name: text(f, "name"),
            lender: text(f, "lender"),
            loanType: text(f, "loanType"),
            arrangement,
            interestType,
            amount: parseMoney(amount),
            annualRate: Number(annualRate),
            repoRate:
              interestType === "floating" && text(f, "repoRate")
                ? number(f, "repoRate")
                : null,
            tenureMonths: Number(tenure),
            startMonth: text(f, "startMonth"),
            emiMode: mode,
            manualEmi:
              mode === "manual" ? parseMoney(text(f, "manualEmi")) : null,
            prepaymentReduction: text(f, "prepaymentReduction"),
            shareMode,
            shares: borrowers.map((personId) => ({
              personId,
              value:
                arrangement === "single"
                  ? shareMode === "percent"
                    ? 100
                    : parseMoney(amount)
                  : shareMode === "percent"
                    ? number(f, `share-${personId}`)
                    : parseMoney(text(f, `share-${personId}`)),
            })),
            createdAt: new Date().toISOString(),
          });
          await submit(loan);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      <fieldset disabled={busy}>
        <label>
          Loan name
          <input
            name="name"
            placeholder="e.g. Our home loan"
            maxLength={200}
            required
          />
        </label>
        <label>
          Loan type
          <input
            name="loanType"
            placeholder="e.g. Home, car, personal, education"
            maxLength={100}
            required
          />
        </label>
        <label className="loan-field-wide">
          Lender
          <input
            name="lender"
            placeholder="e.g. SBI, HDFC Bank"
            maxLength={200}
          />
        </label>
        <label>
          Borrowers
          <Dropdown
            aria-label="Borrowers"
            value={arrangement}
            onChange={(e) => {
              setArrangement(e.target.value);
              setBorrowers([]);
            }}
          >
            <option value="single">Single</option>
            <option value="combined">Combined / shared</option>
          </Dropdown>
        </label>
        <label>
          Interest type
          <Dropdown
            aria-label="Interest type"
            value={interestType}
            onChange={(e) => setInterestType(e.target.value)}
          >
            <option value="fixed">Fixed</option>
            <option value="floating">Floating</option>
          </Dropdown>
        </label>
        <h3 className="loan-form-section">Repayment</h3>
        <label>
          Loan principal (₹)
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 2500000"
            required
          />
        </label>
        <label>
          Annual loan interest rate (%)
          <input
            type="number"
            min="0"
            max="100"
            step="0.001"
            value={annualRate}
            onChange={(e) => setAnnualRate(e.target.value)}
            placeholder="e.g. 8.5"
            required
          />
        </label>
        {interestType === "floating" && (
          <label className="loan-field-wide">
            Reference repo rate (%) · optional
            <input
              name="repoRate"
              type="number"
              min="0"
              max="100"
              step="0.001"
              placeholder="Repo rate on your loan statement"
            />
          </label>
        )}
        <label>
          Tenure (months)
          <input
            type="number"
            min="1"
            max="600"
            step="1"
            value={tenure}
            onChange={(e) => setTenure(e.target.value)}
            placeholder="e.g. 240"
            required
          />
        </label>
        <label>
          First EMI month
          <input
            name="startMonth"
            type="month"
            defaultValue={today().slice(0, 7)}
            required
          />
        </label>
        <label
          className={mode === "calculated" ? "loan-field-wide" : undefined}
        >
          EMI mode
          <Dropdown
            aria-label="EMI mode"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="calculated">Calculate from rate and tenure</option>
            <option value="manual">Enter lender’s EMI</option>
          </Dropdown>
        </label>
        {mode === "manual" && (
          <label>
            Monthly EMI (₹)
            <input
              name="manualEmi"
              inputMode="decimal"
              placeholder="e.g. 21696"
              required
            />
          </label>
        )}
        <label
          className={arrangement === "single" ? "loan-field-wide" : undefined}
        >
          After principal prepayments
          <PrepaymentReduction />
        </label>
        {arrangement === "combined" && (
          <label>
            Share format
            <Dropdown
              aria-label="Share format"
              value={shareMode}
              onChange={(e) => setShareMode(e.target.value)}
            >
              <option value="percent">Percentages totaling 100%</option>
              <option value="amount">Rupee amounts totaling principal</option>
            </Dropdown>
          </label>
        )}
        <p className="loan-emi-preview">
          Calculated EMI: <strong>{preview}</strong>
        </p>
        <div className="loan-borrowers">
          <strong>
            Select loan{" "}
            {arrangement === "single"
              ? "borrower"
              : "borrowers and their shares"}
          </strong>
          <button type="button" onClick={addPerson}>
            Add person
          </button>
          {people.map((p) => (
            <div key={p.id}>
              <label className="loan-person-choice">
                <input
                  type={arrangement === "single" ? "radio" : "checkbox"}
                  name="borrower"
                  checked={borrowers.includes(p.id)}
                  onChange={(e) =>
                    setBorrowers(
                      arrangement === "single"
                        ? [p.id]
                        : e.target.checked
                          ? [...borrowers, p.id]
                          : borrowers.filter((id) => id !== p.id),
                    )
                  }
                />
                {String(p.data.name)}
              </label>
              {arrangement === "combined" && borrowers.includes(p.id) && (
                <label>
                  Share {shareMode === "percent" ? "(%)" : "(₹)"}
                  <input
                    name={`share-${p.id}`}
                    inputMode="decimal"
                    placeholder={
                      shareMode === "percent" ? "e.g. 50" : "e.g. 1250000"
                    }
                    required
                  />
                </label>
              )}
            </div>
          ))}
        </div>
        <p className="loan-estimate">
          For an existing loan, enter its original details and payment / rate
          history from the first EMI month. Otherwise interest and balances will
          be incomplete.
        </p>
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <button type="submit" className="primary">
          {busy ? "Saving…" : "Save loan"}
        </button>
      </fieldset>
    </form>
  );
}
function PrepaymentReduction({ value = "tenure" }: { value?: string }) {
  return (
    <Dropdown
      aria-label="After principal prepayments"
      name="prepaymentReduction"
      defaultValue={value}
    >
      <option value="tenure">Keep EMI, reduce tenure</option>
      <option value="emi">Reduce EMI, keep remaining tenure</option>
    </Dropdown>
  );
}
function LoanEntry({
  type,
  state,
  people,
  emi,
  busy,
  submit,
}: {
  type: Exclude<Form, "create">;
  state: LoanState;
  people: RecordRow[];
  emi: number;
  busy: boolean;
  submit: (action: LoanAction) => Promise<void>;
}) {
  const settings = loanSettings(state),
    [mode, setMode] = useState(settings.emiMode),
    [error, setError] = useState("");
  return (
    <form
      className="loan-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        try {
          const f = new FormData(e.currentTarget);
          let action: LoanAction;
          if (type === "rate")
            action = {
              type,
              month: text(f, "month"),
              annualRate: number(f, "annualRate"),
              repoRate: text(f, "repoRate") ? number(f, "repoRate") : null,
              note: text(f, "note"),
            };
          else if (type === "settings")
            action = {
              type,
              emiMode: mode,
              manualEmi:
                mode === "manual" ? parseMoney(text(f, "manualEmi")) : null,
              prepaymentReduction: text(f, "prepaymentReduction") as
                "tenure" | "emi",
            };
          else
            action = {
              type,
              personId: text(f, "personId"),
              amount: parseMoney(text(f, "amount")),
              date: text(f, "date"),
              month: text(f, "month"),
              note: text(f, "note"),
            };
          await submit(action);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      <fieldset disabled={busy}>
        {(type === "payment" || type === "prepayment") && (
          <>
            <label>
              Who paid
              <Dropdown aria-label="Who paid" name="personId" required>
                {state.details.shares.map((s) => (
                  <option key={s.personId} value={s.personId}>
                    {String(
                      people.find((p) => p.id === s.personId)?.data.name ||
                        "Unknown",
                    )}
                  </option>
                ))}
              </Dropdown>
            </label>
            <label>
              Amount paid (₹)
              <input
                name="amount"
                inputMode="decimal"
                placeholder={
                  type === "payment"
                    ? `Total EMI ${formatMoney(emi)}; enter this person’s contribution`
                    : "e.g. 100000"
                }
                required
              />
            </label>
            <label>
              Payment date
              <input
                name="date"
                type="date"
                max={today()}
                defaultValue={today()}
                required
              />
            </label>
          </>
        )}
        {type !== "settings" && (
          <label>
            {type === "rate"
              ? "Effective EMI month"
              : type === "prepayment"
                ? "Prepayment month (same as payment date)"
                : "EMI month this contribution covers"}
            <input
              name="month"
              type="month"
              min={state.details.startMonth}
              max={today().slice(0, 7)}
              defaultValue={today().slice(0, 7)}
              required
            />
          </label>
        )}
        {type === "rate" && (
          <>
            <label>
              New applied annual loan rate (%)
              <input
                name="annualRate"
                type="number"
                min="0"
                max="100"
                step="0.001"
                placeholder="Rate actually applied by the lender"
                required
              />
            </label>
            <label>
              Reference repo rate (%) · optional
              <input
                name="repoRate"
                type="number"
                min="0"
                max="100"
                step="0.001"
                placeholder="Repo rate shown on the statement"
              />
            </label>
            <p>
              Enter the lender’s effective rate and month. Repo changes are
              recorded manually; the spread is shown in history. Calculated EMI
              is recalculated over the remaining original tenure.
            </p>
          </>
        )}
        {type === "settings" && (
          <>
            <label>
              EMI mode
              <Dropdown
                aria-label="EMI mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                <option value="calculated">Calculated</option>
                <option value="manual">Manual</option>
              </Dropdown>
            </label>
            {mode === "manual" && (
              <label>
                Monthly EMI (₹)
                <input
                  name="manualEmi"
                  inputMode="decimal"
                  defaultValue={
                    settings.manualEmi ? String(settings.manualEmi / 100) : ""
                  }
                  placeholder="e.g. 21696"
                  required
                />
              </label>
            )}
            <label>
              After principal prepayments
              <PrepaymentReduction value={settings.prepaymentReduction} />
            </label>
            <p>
              Settings update the projection from the original loan history.
              Actual payment records remain unchanged. Reducing EMI after a
              prepayment recalculates it over the remaining original tenure.
            </p>
          </>
        )}
        {type !== "settings" && (
          <label>
            Note
            <input
              name="note"
              placeholder={
                type === "rate"
                  ? "e.g. Lender reset after repo rate change"
                  : "e.g. January contribution / bank reference"
              }
              maxLength={1000}
            />
          </label>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit">
          {busy ? "Saving…" : "Save"}
        </button>
      </fieldset>
    </form>
  );
}
