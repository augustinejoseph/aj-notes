"use client";
import { ActionIcon } from "./action-icon";
import { Dropdown } from "./dropdown";
import { useState } from "react";
import type { RecordRow } from "@/lib/model";
import * as local from "@/lib/local";
import {
  expenseStates,
  totals,
  isOverdue,
  formatMoney,
  parseMoney,
  today,
} from "@/lib/expenses";
import type {
  ExpenseState,
  ExpenseDetails,
  ExpenseEvent,
  ExpenseAction,
} from "@/lib/expenses";
import { Modal } from "./modal";

type Form = {
  type: "create" | "edit" | "repayment" | "void" | "void-repayment";
  entry?: ExpenseState;
  targetId?: string;
  initial?: ExpenseDetails;
};
const directionLabel = (direction: string) =>
  direction === "receivable" ? "Owed to you" : "You owe";
function eventLabel(action: ExpenseAction, direction: string) {
  switch (action.type) {
    case "repayment":
      return `${direction === "receivable" ? "Received repayment" : "Paid back"}: ${formatMoney(action.amount)} · ${action.date}`;
    case "edit":
      return `Details corrected · ${action.reason}`;
    case "void-repayment":
      return `Repayment voided · ${action.reason}`;
    case "void":
      return `Entry voided · ${action.reason}`;
    case "close":
      return "Closed";
  }
}
function DetailValues({
  details,
  name,
}: {
  details: ExpenseDetails;
  name: (id: string) => string;
}) {
  return (
    <dl className="history-details">
      <dt>Person</dt>
      <dd>{name(details.personId)}</dd>
      <dt>Direction</dt>
      <dd>{directionLabel(details.direction)}</dd>
      <dt>Amount</dt>
      <dd>{formatMoney(details.amount)}</dd>
      <dt>Reason</dt>
      <dd>{details.reason}</dd>
      <dt>Transaction date</dt>
      <dd>{details.date}</dd>
      <dt>Due date</dt>
      <dd>{details.dueDate || "None"}</dd>
    </dl>
  );
}
export default function Expenses({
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
  const [query, setQuery] = useState(""),
    [direction, setDirection] = useState("all"),
    [person, setPerson] = useState("all"),
    [includeHistory, setIncludeHistory] = useState(false),
    [overdue, setOverdue] = useState(false);
  const [form, setForm] = useState<Form | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const people = rows
    .filter((r) => r.kind === "people" && !r.deleted && !r.data.syncError)
    .sort((a, b) => String(a.data.name).localeCompare(String(b.data.name)));
  const name = (id: string) =>
    String(people.find((p) => p.id === id)?.data.name || "Person unavailable");
  const states = expenseStates(rows),
    total = totals(states);
  const entry = states.find((s) => s.id === selected);
  const original = rows.find((r) => r.kind === "expenses" && r.id === selected)
    ?.data as ExpenseDetails | undefined;
  const rejected = rows.filter(
    (r) =>
      ["people", "expenses", "expense_events"].includes(r.kind) &&
      r.data.syncError &&
      !r.data.rejectionDismissed,
  );
  const filtered = states
    .filter(
      (s) =>
        (direction === "all" || s.details.direction === direction) &&
        (person === "all" || s.details.personId === person) &&
        (includeHistory || (!s.closed && !s.voided)) &&
        (!overdue || isOverdue(s)) &&
        `${name(s.details.personId)} ${s.details.reason}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        b.details.date.localeCompare(a.details.date) ||
        b.details.createdAt.localeCompare(a.details.createdAt),
    );
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const balances = people
    .map((p) => ({
      person: p,
      total: totals(states.filter((s) => s.details.personId === p.id)),
    }))
    .filter((p) => p.total.receivable || p.total.payable);
  return (
    <section className="expenses" aria-label="Expenses">
      <div className="expenses-heading">
        <button
          className="floating-add"
          aria-label="Add expense"
          title="Add expense"
          onClick={() => setForm({ type: "create" })}
        >
          <ActionIcon name="expense" />
        </button>
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <div className="expense-totals">
        <div className="money-card receivable">
          <span>Owed to you</span>
          <strong>{formatMoney(total.receivable)}</strong>
          <small>Overdue {formatMoney(total.overdueReceivable)}</small>
        </div>
        <div className="money-card payable">
          <span>You owe</span>
          <strong>{formatMoney(total.payable)}</strong>
          <small>Overdue {formatMoney(total.overduePayable)}</small>
        </div>
      </div>
      {!!rejected.length && (
        <section className="notice" aria-label="Changes needing review">
          <h2>Changes needing review</h2>
          <p>
            These changes were saved on this device but rejected during sync.
            They are excluded from balances. Review the current entry before
            recording a corrected change.
          </p>
          {rejected.map((r) => (
            <div className="rejected-change" key={r.id}>
              <strong>
                {r.kind === "people"
                  ? String(r.data.name)
                  : r.kind === "expenses"
                    ? String(r.data.reason)
                    : eventLabel(
                        (r.data as unknown as ExpenseEvent).action,
                        states.find((s) => s.id === r.data.entryId)?.details
                          .direction || "receivable",
                      )}
              </strong>
              <p>{String(r.data.syncError)}</p>
              <details>
                <summary>Original proposed values</summary>
                {r.kind === "expenses" ? (
                  <DetailValues
                    details={r.data as unknown as ExpenseDetails}
                    name={name}
                  />
                ) : r.kind === "people" ? (
                  <p>{String(r.data.name)}</p>
                ) : (r.data as unknown as ExpenseEvent).action.type ===
                  "edit" ? (
                  <DetailValues
                    details={
                      (
                        (r.data as unknown as ExpenseEvent).action as Extract<
                          ExpenseAction,
                          { type: "edit" }
                        >
                      ).details
                    }
                    name={name}
                  />
                ) : (
                  <p>
                    {eventLabel(
                      (r.data as unknown as ExpenseEvent).action,
                      states.find((s) => s.id === r.data.entryId)?.details
                        .direction || "receivable",
                    )}
                  </p>
                )}
              </details>
              {r.kind === "expenses" && (
                <button
                  onClick={() =>
                    setForm({
                      type: "create",
                      initial: r.data as unknown as ExpenseDetails,
                    })
                  }
                >
                  Create corrected entry
                </button>
              )}
              {r.kind === "expense_events" && (
                <button onClick={() => setSelected(String(r.data.entryId))}>
                  Review entry
                </button>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  void run(() => local.dismissFinancialRejection(r))
                }
              >
                Dismiss notice
              </button>
            </div>
          ))}
        </section>
      )}
      {!!balances.length && (
        <details className="person-balances" open>
          <summary>Balances by person</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Owed to you</th>
                  <th>You owe</th>
                </tr>
              </thead>
              <tbody>
                {balances.map(({ person: p, total: t }) => (
                  <tr key={p.id}>
                    <th>
                      <button onClick={() => setPerson(p.id)}>
                        {String(p.data.name)}
                      </button>
                    </th>
                    <td>{formatMoney(t.receivable)}</td>
                    <td>{formatMoney(t.payable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="expense-filters">
        <input
          aria-label="Search expenses"
          placeholder="Search person or reason"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Dropdown
          aria-label="Direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
        >
          <option value="all">Both directions</option>
          <option value="receivable">Owed to you</option>
          <option value="payable">You owe</option>
        </Dropdown>
        <Dropdown
          aria-label="Person"
          value={person}
          onChange={(e) => setPerson(e.target.value)}
        >
          <option value="all">All people</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {String(p.data.name)}
            </option>
          ))}
        </Dropdown>
        <label>
          <input
            type="checkbox"
            checked={includeHistory}
            onChange={(e) => setIncludeHistory(e.target.checked)}
          />{" "}
          History
        </label>
        <label>
          <input
            type="checkbox"
            checked={overdue}
            onChange={(e) => setOverdue(e.target.checked)}
          />{" "}
          Overdue only
        </label>
      </div>
      <div className="expense-list">
        {filtered.map((s) => (
          <button
            className={`expense-row ${s.details.direction}`}
            key={s.id}
            onClick={() => setSelected(s.id)}
          >
            <span>
              <strong>{name(s.details.personId)}</strong>
              <span>{s.details.reason}</span>
              <small>
                {s.details.date}
                {s.details.dueDate ? ` · Due ${s.details.dueDate}` : ""}
              </small>
            </span>
            <span className="expense-row-amount">
              <strong>{formatMoney(s.remaining)}</strong>
              <small>{directionLabel(s.details.direction)}</small>
              {isOverdue(s) && (
                <span className="status-badge overdue">Overdue</span>
              )}
            </span>
          </button>
        ))}
        {!filtered.length && (
          <p className="empty-list">
            No entries here. Add an entry or change your filters.
          </p>
        )}
      </div>
      {entry && !form && (
        <Modal
          title={name(entry.details.personId)}
          close={() => setSelected(null)}
          className="expense-detail"
        >
          {error && (
            <p role="alert" className="notice">
              {error}
            </p>
          )}
          <p className={`direction-label ${entry.details.direction}`}>
            {directionLabel(entry.details.direction)}
            {isOverdue(entry) ? " · Overdue" : ""}
          </p>
          <h3>{entry.details.reason}</h3>
          <p>
            Transaction {entry.details.date}
            {entry.details.dueDate ? ` · Due ${entry.details.dueDate}` : ""}
          </p>
          <dl className="entry-amounts">
            <div>
              <dt>Original amount</dt>
              <dd>{formatMoney(original!.amount)}</dd>
            </div>
            {original!.amount !== entry.details.amount && (
              <div>
                <dt>Corrected amount</dt>
                <dd>{formatMoney(entry.details.amount)}</dd>
              </div>
            )}
            <div>
              <dt>Repaid</dt>
              <dd>{formatMoney(entry.repaid)}</dd>
            </div>
            <div>
              <dt>Remaining</dt>
              <dd>{formatMoney(entry.remaining)}</dd>
            </div>
          </dl>
          <label className="repayment-progress">
            Repayment progress ·{" "}
            {Math.round((entry.repaid / entry.details.amount) * 100)}%
            <progress value={entry.repaid} max={entry.details.amount} />
          </label>
          {!entry.voided && (
            <div className="entry-actions">
              {entry.remaining > 0 && (
                <button
                  className="primary"
                  onClick={() => setForm({ type: "repayment", entry })}
                >
                  {entry.details.direction === "receivable"
                    ? "Receive repayment"
                    : "Pay back"}
                </button>
              )}
              <button onClick={() => setForm({ type: "edit", entry })}>
                Edit details
              </button>
              {entry.status === "Repaid" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      local.addExpenseEvent(
                        entry.id,
                        { type: "close" },
                        entry.lastId,
                      ),
                    )
                  }
                >
                  Close entry
                </button>
              )}
              <button
                className="danger"
                onClick={() => setForm({ type: "void", entry })}
              >
                Void entry
              </button>
            </div>
          )}
          <h3>Event history</h3>
          <ol className="expense-history">
            <li>
              <strong>Created · initial money transfer recorded</strong>
              <time>{new Date(original!.createdAt).toLocaleString()}</time>
              <p>
                {formatMoney(original!.amount)} · {original!.reason}
              </p>
              <details>
                <summary>Original details</summary>
                <DetailValues details={original!} name={name} />
              </details>
            </li>
            {entry.events.map((ev) => (
              <li key={ev.id}>
                <strong>
                  {eventLabel(ev.data.action, entry.details.direction)}
                </strong>
                <time>{new Date(ev.data.createdAt).toLocaleString()}</time>
                {ev.reopened && (
                  <p>
                    Reopened because this correction restored an outstanding
                    balance.
                  </p>
                )}
                {ev.data.action.type === "edit" && (
                  <details>
                    <summary>Corrected details</summary>
                    <DetailValues
                      details={ev.data.action.details}
                      name={name}
                    />
                  </details>
                )}
                {ev.data.action.type === "repayment" && (
                  <>
                    {entry.repayments.find((r) => r.id === ev.id)?.voided ? (
                      <small>Voided</small>
                    ) : (
                      !entry.voided && (
                        <button
                          className="danger"
                          onClick={() =>
                            setForm({
                              type: "void-repayment",
                              entry,
                              targetId: ev.id,
                            })
                          }
                        >
                          Void this repayment
                        </button>
                      )
                    )}
                  </>
                )}
              </li>
            ))}
          </ol>
        </Modal>
      )}
      {form && (
        <ExpenseForm
          key={`${form.type}:${form.entry?.id || "new"}`}
          form={form}
          people={people}
          close={() => setForm(null)}
          saved={async () => {
            await reload();
            setForm(null);
          }}
        />
      )}
    </section>
  );
}
function ExpenseForm({
  form,
  people,
  close,
  saved,
}: {
  form: Form;
  people: RecordRow[];
  close: () => void;
  saved: () => Promise<void>;
}) {
  const initial = form.entry?.details || form.initial;
  const [personId, setPersonId] = useState(
      people.some((p) => p.id === initial?.personId) ? initial!.personId : "",
    ),
    [newName, setNewName] = useState(""),
    [addingPerson, setAddingPerson] = useState(false),
    [direction, setDirection] = useState<"receivable" | "payable">(
      initial?.direction || "receivable",
    );
  const [amount, setAmount] = useState(
      form.type === "repayment"
        ? String((form.entry?.remaining || 0) / 100)
        : initial
          ? String(initial.amount / 100)
          : "",
    ),
    [reason, setReason] = useState(initial?.reason || ""),
    [date, setDate] = useState(
      form.type === "repayment" ? today() : initial?.date || today(),
    ),
    [dueDate, setDueDate] = useState(initial?.dueDate || ""),
    [correction, setCorrection] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const detailsForm = form.type === "create" || form.type === "edit";
  const title = {
    create: "Add money entry",
    edit: "Correct entry details",
    repayment: direction === "receivable" ? "Receive repayment" : "Pay back",
    void: "Void entry",
    "void-repayment": "Void repayment",
  }[form.type];
  return (
    <Modal
      title={title}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="expense-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            if (detailsForm) {
              let selected = personId;
              const items: Parameters<typeof local.saveFinancial>[0] = [];
              if (addingPerson) {
                const name = newName.trim();
                if (!name) throw new Error("Select or add a person");
                selected =
                  people.find(
                    (p) =>
                      String(p.data.name).trim().toLowerCase() ===
                      name.toLowerCase(),
                  )?.id || "";
                if (!selected) {
                  selected = crypto.randomUUID();
                  items.push({ kind: "people", id: selected, data: { name } });
                }
              }
              if (!selected)
                throw new Error("Select a person or add a new person");
              const details: ExpenseDetails = {
                personId: selected,
                direction,
                amount: parseMoney(amount),
                reason: reason.trim(),
                date,
                dueDate: dueDate || null,
                createdAt: initial?.createdAt || new Date().toISOString(),
              };
              if (form.type === "create")
                items.push({
                  kind: "expenses",
                  id: crypto.randomUUID(),
                  data: details,
                });
              else {
                const entry = form.entry!;
                items.push({
                  kind: "expense_events",
                  id: crypto.randomUUID(),
                  data: {
                    entryId: entry.id,
                    previousId: entry.lastId,
                    createdAt: new Date().toISOString(),
                    action: {
                      type: "edit",
                      details,
                      reason: correction.trim(),
                    },
                  },
                });
              }
              await local.saveFinancial(items);
            } else {
              const entry = form.entry!;
              const action: ExpenseAction =
                form.type === "repayment"
                  ? { type: "repayment", amount: parseMoney(amount), date }
                  : form.type === "void-repayment"
                    ? {
                        type: "void-repayment",
                        targetId: form.targetId!,
                        reason: correction.trim(),
                      }
                    : { type: "void", reason: correction.trim() };
              await local.addExpenseEvent(entry.id, action, entry.lastId);
            }
            await saved();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          {detailsForm && (
            <>
              <label>
                Person
                <Dropdown
                  aria-label="Person"
                  value={personId}
                  onChange={(e) => {
                    setPersonId(e.target.value);
                    setAddingPerson(false);
                  }}
                >
                  <option value="">Select a person…</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {String(p.data.name)}
                    </option>
                  ))}
                </Dropdown>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAddingPerson(!addingPerson);
                  setNewName("");
                }}
              >
                {" "}
                {addingPerson ? "Cancel new person" : "＋ Add new person"}
              </button>
              {addingPerson && (
                <label>
                  Person name
                  <input
                    required
                    maxLength={200}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </label>
              )}
              {addingPerson && newName.trim() && (
                <div className="similar-people">
                  <small>Similar existing people</small>
                  {people
                    .filter(
                      (p) =>
                        String(p.data.name)
                          .toLowerCase()
                          .includes(newName.trim().toLowerCase()) ||
                        newName
                          .trim()
                          .toLowerCase()
                          .includes(String(p.data.name).toLowerCase()),
                    )
                    .map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => {
                          setPersonId(p.id);
                          setAddingPerson(false);
                        }}
                      >
                        {String(p.data.name)} · Use this person
                      </button>
                    ))}
                  {!people.some(
                    (p) =>
                      String(p.data.name)
                        .toLowerCase()
                        .includes(newName.trim().toLowerCase()) ||
                      newName
                        .trim()
                        .toLowerCase()
                        .includes(String(p.data.name).toLowerCase()),
                  ) && <p>No similar people found.</p>}
                </div>
              )}
              <label>
                Direction
                <Dropdown
                  aria-label="Direction"
                  value={direction}
                  onChange={(e) =>
                    setDirection(e.target.value as typeof direction)
                  }
                >
                  <option value="receivable">
                    Owed to you · money I lent or paid
                  </option>
                  <option value="payable">
                    You owe · money I borrowed or received
                  </option>
                </Dropdown>
              </label>
            </>
          )}
          {(detailsForm || form.type === "repayment") && (
            <>
              <label>
                Amount (INR)
                <input
                  required
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label>
                Transaction date
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </>
          )}
          {detailsForm && (
            <>
              <label>
                Reason
                <input
                  required
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <label>
                Due date (optional)
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </label>
            </>
          )}
          {["edit", "void", "void-repayment"].includes(form.type) && (
            <label>
              Reason for correction
              <input
                required
                maxLength={1000}
                value={correction}
                onChange={(e) => setCorrection(e.target.value)}
              />
            </label>
          )}
          {form.type === "create" && (
            <p className="muted">
              Record money that has already changed hands. Repayments are added
              separately.
            </p>
          )}
          {form.type === "void" && (
            <p>
              Voiding excludes this entry from balances. Its details and
              repayments remain in history.
            </p>
          )}
          {form.type === "void-repayment" && (
            <p>
              This restores the repayment amount to the outstanding balance and
              reopens a closed entry.
            </p>
          )}
          {error && (
            <p role="alert" className="notice">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary" type="submit">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
