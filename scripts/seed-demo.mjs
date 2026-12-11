import "./load-config.mjs";
import postgres from "postgres";
import { createHash } from "node:crypto";
const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 5 });
const id = (owner, key) => {
  const hex = createHash("sha256")
    .update(`${owner}:demo-v1:${key}`)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const date = (offset) =>
  new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
try {
  const users = await sql`SELECT id FROM users`;
  if (users.length !== 1)
    throw new Error(
      "Demo seed requires exactly one existing account to select its owner safely.",
    );
  const owner = users[0].id;
  let count = 0;
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${owner},0))`;
    async function add(kind, key, data) {
      const entityId = id(owner, key);
      const inserted =
        await tx`INSERT INTO ${tx(kind)} (id,owner,revision,deleted,data) VALUES (${entityId},${owner},1,false,${tx.json(data)}) ON CONFLICT(id) DO NOTHING RETURNING id`;
      if (inserted.length) {
        await tx`INSERT INTO changes(owner,payload) VALUES (${owner},${tx.json({ id: entityId, kind, revision: 1, deleted: false, data })})`;
        count++;
      }
      return entityId;
    }
    const people = [];
    for (const name of [
      "Ananya Sharma",
      "Ananya Shah",
      "Rahul Menon",
      "Priya Nair",
      "David Thomas",
    ])
      people.push(await add("people", name, { name }));
    for (let i = 0; i < 10; i++) {
      const amount = (i + 1) * 125000;
      const entryId = await add("expenses", `expense-${i}`, {
        personId: people[i % people.length],
        direction: i % 2 ? "payable" : "receivable",
        amount,
        reason:
          [
            "Weekend trip accommodation",
            "Shared groceries",
            "Emergency loan",
            "Dinner split",
            "Concert tickets",
          ][i % 5] + " · Sample",
        date: date(-35 + i * 3),
        dueDate: i === 9 ? null : date(i < 5 ? -7 : 14),
        createdAt: new Date().toISOString(),
      });
      let previousId = null;
      async function event(key, action) {
        previousId = await add("expense_events", `expense-${i}-${key}`, {
          entryId,
          previousId,
          createdAt: new Date().toISOString(),
          action,
        });
      }
      if ([1, 2, 3, 6, 7].includes(i))
        await event("repayment", {
          type: "repayment",
          amount: i === 1 || i === 6 ? amount / 2 : amount,
          date: date(-2),
        });
      if (i === 3) await event("close", { type: "close" });
      if (i === 4)
        await event("void", {
          type: "void",
          reason: "Sample cancelled transfer",
        });
      if (i === 7)
        await event("void-repayment", {
          type: "void-repayment",
          targetId: previousId,
          reason: "Sample payment reversal",
        });
    }
    const folder = await add("folders", "personal", {
      title: "Sample · Personal",
    });
    const work = await add("folders", "work", { title: "Sample · Work" });
    const text = (type, text, props = {}) => ({
      type,
      props,
      content: [{ type: "text", text, styles: {} }],
    });
    for (const [i, title] of [
      "Trip planning",
      "Project ideas",
      "Weekly review",
      "Reading list",
      "Quick thoughts",
    ].entries()) {
      const document = [
        text("heading", title, { level: 1 }),
        text(
          "paragraph",
          "Sample note — explore the editor and replace this with your own notes.",
        ),
        text("bulletListItem", "Keep the useful details together"),
        text("numberedListItem", "Choose the next step"),
        text("checkListItem", "Review the plan", { checked: i % 2 === 0 }),
        text("quote", "Small steps make steady progress."),
      ];
      const summaryId = id(owner, `summary-${i}`);
      const noteId = await add("notes", `note-${i}`, {
        title: `Sample · ${title}`,
        folderId: i === 4 ? null : i % 2 ? work : folder,
        document,
        schemaVersion: 1,
        ...(i === 0 ? { currentSummaryId: summaryId } : {}),
      });
      if (i === 0)
        await add("summaries", `summary-${i}`, {
          noteId,
          document: [
            text(
              "paragraph",
              "Plan the trip, collect details, and review the next step.",
            ),
          ],
          sourceSnapshot: document,
          sourceRevision: 1,
          model: "Sample",
          instructions: "Sample summary",
          createdAt: new Date().toISOString(),
        });
    }
  });
  console.log(`Added ${count} sample records; existing records preserved.`);
} finally {
  await sql.end();
}
