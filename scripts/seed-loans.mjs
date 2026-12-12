import "./load-config.mjs";
import { registerHooks } from "node:module";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import postgres from "postgres";

// Node 24 executes the shared TypeScript validators; resolve their local extensionless imports.
const libURL = new URL("../lib/", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith(".") &&
        context.parentURL?.startsWith(libURL) &&
        !/\.[cm]?[jt]s$/.test(specifier)
        ? `${specifier}.ts`
        : specifier,
      context,
    );
  },
});
const { buildLoanSamples, SAMPLE_AS_OF } = await import("./loan-samples.mjs");
const { loanStates, loanLedger } = await import("../lib/loans.ts");
const url = new URL(process.env.DATABASE_URL);
assert(
  ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    url.pathname === "/aj_notes_local",
  "Loan samples may only be seeded into local aj_notes_local.",
);
const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 5 });
try {
  const users = await sql`SELECT id FROM users`;
  assert.equal(
    users.length,
    1,
    "Loan seed requires exactly one existing local account.",
  );
  const owner = users[0].id;
  if (process.env.ALLOWED_EMAIL)
    assert.equal(
      owner,
      createHash("sha256")
        .update(process.env.ALLOWED_EMAIL.trim().toLowerCase())
        .digest("hex"),
      "The local account must match ALLOWED_EMAIL.",
    );
  const samples = buildLoanSamples(owner);
  const states = loanStates(samples);
  assert.equal(states.length, 7);
  let inserted = 0;
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${owner},0))`;
    for (const row of samples) {
      const occupied =
        await tx`SELECT owner FROM ${tx(row.kind)} WHERE id=${row.id}`;
      assert(
        !occupied.length || occupied[0].owner === owner,
        "Sample ID is already owned by another account.",
      );
      const added =
        await tx`INSERT INTO ${tx(row.kind)} (id,owner,revision,deleted,data) VALUES (${row.id},${owner},1,false,${tx.json(row.data)}) ON CONFLICT(id) DO NOTHING RETURNING id`;
      if (added.length) {
        await tx`INSERT INTO changes(owner,payload) VALUES (${owner},${tx.json(row)})`;
        inserted++;
      }
    }
    for (const kind of ["loan_people", "loans", "loan_events"]) {
      const ids = samples.filter((r) => r.kind === kind).map((r) => r.id);
      const found =
        await tx`SELECT count(*)::int AS count FROM ${tx(kind)} WHERE owner=${owner} AND id IN ${tx(ids)}`;
      assert.equal(found[0].count, ids.length, `Missing seeded ${kind}`);
    }
  });
  console.log(
    `Added ${inserted} local sample records; existing records preserved. Snapshot: ${SAMPLE_AS_OF}.`,
  );
  console.table(
    states.map((state) => {
      const ledger = loanLedger(state, SAMPLE_AS_OF.slice(0, 7)),
        last = ledger.at(-1);
      return {
        loan: state.details.name,
        events: state.events.length,
        firstMonth: state.details.startMonth,
        principalINR: state.details.amount / 100,
        outstandingINR: (last?.balance ?? state.details.amount) / 100,
        interestPaidINR:
          ledger.reduce((sum, m) => sum + m.interestPaid, 0) / 100,
      };
    }),
  );
} finally {
  await sql.end();
}
