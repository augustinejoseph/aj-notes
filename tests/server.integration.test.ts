import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "../lib/db";
import { mutate, summarize, pullChanges } from "../lib/server";
import type { Mutation, RecordRow } from "../lib/model";
const url = process.env.NOTES_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (
    !["localhost", "127.0.0.1"].includes(parsed.hostname) ||
    parsed.port !== "5544" ||
    parsed.pathname !== "/aj_notes_test"
  )
    throw new Error(
      "Integration tests require the isolated local test DB on port 5544",
    );
  process.env.DATABASE_URL = url;
}
describe.skipIf(!url)("PostgreSQL sync and summary integration", () => {
  let owner: string, noteId: string;
  const note = (extra: Partial<Mutation> = {}): Mutation => ({
    id: randomUUID(),
    kind: "notes",
    entityId: noteId,
    baseRevision: 0,
    deleted: false,
    data: {
      title: "A note",
      folderId: null,
      document: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Important source", styles: {} }],
        },
      ],
    },
    ...extra,
  });
  beforeEach(async () => {
    owner = randomUUID();
    noteId = randomUUID();
    await sql()`INSERT INTO users(id,email) VALUES (${owner},${owner + "@example.test"})`;
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await sql().end();
  });
  async function financial(
    kind: "people" | "expenses" | "expense_events",
    data: RecordRow["data"],
    entityId: string = randomUUID(),
    account = owner,
  ) {
    return mutate(account, {
      id: randomUUID(),
      kind,
      entityId,
      baseRevision: 0,
      deleted: false,
      data,
    });
  }
  async function expenseFixture() {
    const person = await financial("people", { name: "Alex" });
    const result = await financial("expenses", {
      personId: person.rows[0].id,
      direction: "receivable",
      amount: 10000,
      reason: "Dinner",
      date: "2026-12-11",
      dueDate: null,
      createdAt: "2026-12-11T12:00:00.000Z",
    });
    return result.rows[0];
  }
  it("protects expense retries and rejects concurrent repayments", async () => {
    const entry = await expenseFixture();
    const event = {
      entryId: entry.id,
      previousId: null,
      createdAt: "2026-12-11T13:00:00.000Z",
      action: { type: "repayment", amount: 7000, date: "2026-12-11" },
    };
    const m: Mutation = {
      id: randomUUID(),
      kind: "expense_events",
      entityId: randomUUID(),
      baseRevision: 0,
      deleted: false,
      data: event,
    };
    const competing: Mutation = {
      ...m,
      id: randomUUID(),
      entityId: randomUUID(),
    };
    const results = await Promise.all([
      mutate(owner, m),
      mutate(owner, competing),
    ]);
    expect(results.filter((r) => r.rows.length === 1)).toHaveLength(1);
    expect(results.filter((r) => "rejected" in r)).toHaveLength(1);
    expect(await mutate(owner, m)).toEqual(results[0]);
    expect(await mutate(owner, competing)).toEqual(results[1]);
    const [{ count }] =
      await sql()`SELECT count(*)::int AS count FROM expense_events WHERE owner=${owner}`;
    expect(count).toBe(1);
  });
  it("keeps financial history immutable and enforces ownership", async () => {
    const entry = await expenseFixture();
    expect(await financial("expenses", entry.data, entry.id)).toHaveProperty(
      "rejected",
    );
    const other = randomUUID();
    await sql()`INSERT INTO users(id,email) VALUES (${other},${other + "@example.test"})`;
    expect(
      await financial("expenses", entry.data, randomUUID(), other),
    ).toHaveProperty("rejected");
    expect(
      await financial(
        "expense_events",
        {
          entryId: entry.id,
          previousId: null,
          createdAt: "2026-12-11T13:00:00.000Z",
          action: { type: "void", reason: "Wrong account" },
        },
        randomUUID(),
        other,
      ),
    ).toHaveProperty("rejected");
    expect((await pullChanges(other, 0)).changes).toHaveLength(0);
  });
  it("persists once when an acknowledged response is lost and retried", async () => {
    const m = note();
    const first = await mutate(owner, m);
    const second = await mutate(owner, m);
    expect(second).toEqual(first);
    const [{ count }] =
      await sql()`SELECT count(*)::int AS count FROM changes WHERE owner=${owner}`;
    expect(count).toBe(1);
  });
  it("soft deletes and restores content, summaries and history", async () => {
    const created = (await mutate(owner, note())).rows[0];
    const changed = (
      await mutate(
        owner,
        note({
          baseRevision: created.revision,
          data: { ...created.data, document: [] },
        }),
      )
    ).rows[0];
    expect(
      await sql()`SELECT * FROM note_versions WHERE owner=${owner}`,
    ).toHaveLength(0);
    await mutate(owner, {
      id: randomUUID(),
      kind: "note_versions",
      entityId: randomUUID(),
      baseRevision: 0,
      deleted: false,
      data: {
        noteId,
        title: created.data.title,
        document: created.data.document,
        createdAt: new Date().toISOString(),
      },
    });
    const versions =
      await sql()`SELECT * FROM note_versions WHERE owner=${owner}`;
    expect(versions).toHaveLength(1);
    expect(versions[0].data.document).toEqual(created.data.document);
    const trashed = (
      await mutate(
        owner,
        note({ baseRevision: changed.revision, deleted: true, data: {} }),
      )
    ).rows[0];
    expect(trashed.data).toEqual(changed.data);
    const restored = (
      await mutate(
        owner,
        note({ baseRevision: trashed.revision, data: trashed.data }),
      )
    ).rows[0];
    expect(restored.id).toBe(noteId);
    expect(restored.deleted).toBe(false);
    expect(
      await sql()`SELECT * FROM note_versions WHERE owner=${owner}`,
    ).toHaveLength(1);
  });
  it("blocks direct and folder deletion until every child is unlocked", async () => {
    const folderId = randomUUID();
    await mutate(owner, {
      id: randomUUID(),
      kind: "folders",
      entityId: folderId,
      baseRevision: 0,
      deleted: false,
      data: { title: "Protected" },
    });
    const locked = (
      await mutate(
        owner,
        note({ data: { ...note().data, folderId, locked: true } }),
      )
    ).rows[0];
    await expect(
      mutate(
        owner,
        note({
          baseRevision: locked.revision,
          deleted: true,
          data: { locked: false },
        }),
      ),
    ).rejects.toThrow(/Unlock/);
    const remove = {
      id: randomUUID(),
      kind: "folders" as const,
      entityId: folderId,
      baseRevision: 1,
      deleted: true,
      data: { deleteNotes: true },
    };
    await expect(mutate(owner, remove)).rejects.toThrow(/Unlock all/);
    await expect(
      mutate(owner, {
        ...remove,
        id: randomUUID(),
        data: { deleteNotes: false },
      }),
    ).rejects.toThrow(/Unlock all/);
    await mutate(
      owner,
      note({
        baseRevision: locked.revision,
        data: { ...locked.data, locked: false },
      }),
    );
    const removed = await mutate(owner, remove);
    expect(removed.rows.find((r) => r.id === noteId)?.data.document).toEqual(
      locked.data.document,
    );
    expect(removed.rows.find((r) => r.id === noteId)?.deleted).toBe(true);
  });
  it("keeps saved versions immutable, owned and retry safe", async () => {
    await mutate(owner, note());
    const save: Mutation = {
      id: randomUUID(),
      kind: "note_versions",
      entityId: randomUUID(),
      baseRevision: 0,
      deleted: false,
      data: {
        noteId,
        title: "Previous text",
        document: [],
        createdAt: new Date().toISOString(),
      },
    };
    const first = await mutate(owner, save);
    expect(await mutate(owner, save)).toEqual(first);
    await expect(
      mutate(owner, { ...save, id: randomUUID(), baseRevision: 1 }),
    ).rejects.toThrow(/cannot be changed/);
    await expect(
      mutate(owner, {
        ...save,
        id: randomUUID(),
        entityId: randomUUID(),
        data: { ...save.data, noteId: randomUUID() },
      }),
    ).rejects.toThrow(/unavailable/);
  });
  it("syncs a note created and deleted entirely offline as a tombstone", async () => {
    const result = await mutate(owner, note({ deleted: true, data: {} }));
    expect(result.rows[0].deleted).toBe(true);
    expect(result.rows[0].revision).toBe(1);
    const stale = await mutate(owner, note());
    expect(stale.conflict).toBe(true);
    expect(stale.rows.some((r) => r.id !== noteId && !r.deleted)).toBe(true);
  });
  it("paginates large documents without exceeding hosting response limits", async () => {
    const data = {
      title: "Large note",
      folderId: null,
      document: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "x".repeat(1800000), styles: {} }],
        },
      ],
    };
    await mutate(owner, note({ data }));
    await mutate(owner, note({ entityId: randomUUID(), data }));
    const first = await pullChanges(owner, 0);
    expect(first.changes).toHaveLength(1);
    expect(first.more).toBe(true);
    expect(JSON.stringify(first).length).toBeLessThan(3200000);
    const second = await pullChanges(owner, first.cursor);
    expect(second.changes).toHaveLength(1);
    expect(second.more).toBe(false);
  });
  it("keeps concurrent offline edits on one note", async () => {
    await mutate(owner, note());
    const [a, b] = await Promise.all([
      mutate(
        owner,
        note({
          baseRevision: 1,
          data: { title: "Device A", folderId: null, document: [] },
        }),
      ),
      mutate(
        owner,
        note({
          baseRevision: 1,
          data: { title: "Device B", folderId: null, document: [] },
        }),
      ),
    ]);
    expect([a.conflict, b.conflict].filter(Boolean)).toHaveLength(1);
    const rows =
      await sql()`SELECT * FROM notes WHERE owner=${owner} AND deleted=false`;
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(noteId);
    const titles = [
      rows[0].data.title,
      ...rows[0].data.conflictVersions.map((v: { title: string }) => v.title),
    ];
    expect(titles).toContain("Device A");
    expect(titles).toContain("Device B");
  });
  it("retains server-owned versions, restores, and retries without duplicating history", async () => {
    await mutate(owner, note());
    await mutate(
      owner,
      note({
        baseRevision: 1,
        data: { title: "Device A", folderId: null, document: [] },
      }),
    );
    const upload = note({
      baseRevision: 1,
      data: { title: "Device B", folderId: null, document: [] },
    });
    const conflict = await mutate(owner, upload);
    expect(await mutate(owner, upload)).toEqual(conflict);
    const current = conflict.rows.find((r) => r.id === noteId)!;
    expect(current.data.conflictVersions).toHaveLength(1);
    const version = current.data.conflictVersions![0];
    const restored = await mutate(
      owner,
      note({
        baseRevision: current.revision,
        data: {
          title: version.title,
          folderId: version.folderId,
          document: version.document,
          restoreConflictRevision: version.revision,
          conflictVersions: [],
        },
      }),
    );
    expect(restored.rows[0].id).toBe(noteId);
    expect(restored.rows[0].data.title).toBe("Device A");
    expect(restored.rows[0].data.conflictVersions?.map((v) => v.title)).toEqual(
      ["Device A", "Device B"],
    );
    const edited = await mutate(
      owner,
      note({ baseRevision: restored.rows[0].revision }),
    );
    expect(edited.rows[0].data.conflictVersions).toEqual(
      restored.rows[0].data.conflictVersions,
    );
  });
  it("preserves newer server content before accepting a stale deletion", async () => {
    await mutate(owner, note());
    await mutate(
      owner,
      note({
        baseRevision: 1,
        data: { title: "Newer edit", folderId: null, document: [] },
      }),
    );
    await mutate(owner, note({ baseRevision: 1, deleted: true }));
    const rows = await sql()`SELECT * FROM notes WHERE owner=${owner}`;
    expect(rows.find((r) => r.id === noteId)?.deleted).toBe(true);
    expect(rows.find((r) => r.id !== noteId)?.data.title).toContain(
      "Newer edit",
    );
  });
  it("moves folder children to Unfiled and emits incremental changes", async () => {
    const folderId = randomUUID();
    await mutate(owner, {
      id: randomUUID(),
      kind: "folders",
      entityId: folderId,
      baseRevision: 0,
      deleted: false,
      data: { title: "Folder" },
    });
    await mutate(
      owner,
      note({ data: { title: "Filed", folderId, document: [] } }),
    );
    const result = await mutate(owner, {
      id: randomUUID(),
      kind: "folders",
      entityId: folderId,
      baseRevision: 1,
      deleted: true,
      data: {},
    });
    const changes = await pullChanges(owner, 0);
    expect(
      (changes.changes.at(-1)?.payload as RecordRow).data.folderId,
    ).toBeNull();
    expect(result.rows).toHaveLength(1);
  });
  it.each([false, true])(
    "deletes a folder atomically with deleteNotes=%s",
    async (deleteNotes) => {
      const folderId = randomUUID();
      await mutate(owner, {
        id: randomUUID(),
        kind: "folders",
        entityId: folderId,
        baseRevision: 0,
        deleted: false,
        data: { title: "Folder" },
      });
      await mutate(
        owner,
        note({ data: { title: "Inside", folderId, document: [] } }),
      );
      const summaryId = randomUUID();
      await sql()`INSERT INTO summaries(id,owner,revision,deleted,data) VALUES (${summaryId},${owner},1,false,${sql().json({ noteId, document: [] })})`;
      // A second device renames the folder and creates another note before deletion arrives.
      await mutate(owner, {
        id: randomUUID(),
        kind: "folders",
        entityId: folderId,
        baseRevision: 1,
        deleted: false,
        data: { title: "Renamed" },
      });
      const remoteId = randomUUID();
      await mutate(
        owner,
        note({
          entityId: remoteId,
          data: { title: "Other device", folderId, document: [] },
        }),
      );
      const outsideId = randomUUID();
      await mutate(owner, note({ entityId: outsideId }));
      const deletion: Mutation = {
        id: randomUUID(),
        kind: "folders",
        entityId: folderId,
        baseRevision: 1,
        deleted: true,
        data: { deleteNotes },
      };
      const result = await mutate(owner, deletion);
      expect(await mutate(owner, deletion)).toEqual(result);
      const [folder] = await sql()`SELECT * FROM folders WHERE id=${folderId}`;
      expect(folder.deleted).toBe(true);
      const inside =
        await sql()`SELECT * FROM notes WHERE id IN (${noteId},${remoteId})`;
      expect(inside).toHaveLength(2);
      for (const child of inside) {
        expect(child.deleted).toBe(deleteNotes);
        if (!deleteNotes) expect(child.data.folderId).toBe(null);
      }
      const [outside] = await sql()`SELECT * FROM notes WHERE id=${outsideId}`;
      expect(outside.deleted).toBe(false);
      const [summary] =
        await sql()`SELECT * FROM summaries WHERE id=${summaryId}`;
      expect(summary.deleted).toBe(false); // Summaries remain attached for Trash restoration.
      const changes = await pullChanges(owner, 0);
      expect(
        changes.changes.some(
          (c) =>
            c.payload.id === noteId &&
            c.payload.deleted === deleteNotes &&
            (deleteNotes || c.payload.data.folderId === null),
        ),
      ).toBe(true);
    },
  );
  it("prevents one owner from overwriting another owner’s UUID", async () => {
    await mutate(owner, note());
    const stranger = randomUUID();
    await sql()`INSERT INTO users(id,email) VALUES (${stranger},${stranger + "@example.test"})`;
    await expect(mutate(stranger, note())).rejects.toThrow("ID unavailable");
  });
  it("retains edited summaries across regeneration and deletes just the selected version", async () => {
    process.env.OPENROUTER_API_KEY = "test-only";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  overview: "Overview",
                  bullets: ["Key point"],
                }),
              },
            },
          ],
        }),
      ),
    );
    await mutate(owner, note());
    const job = randomUUID();
    const first = (await summarize(owner, job, noteId, 1)) as {
      rows: RecordRow[];
    };
    expect(await summarize(owner, job, noteId, 1)).toEqual(first);
    const summary = first.rows.find((r) => r.kind === "summaries")!;
    await mutate(owner, {
      id: randomUUID(),
      kind: "summaries",
      entityId: summary.id,
      baseRevision: 1,
      deleted: false,
      data: {
        document: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Manual tweak", styles: {} }],
          },
        ],
      },
    });
    const second = (await summarize(owner, randomUUID(), noteId, 2)) as {
      rows: RecordRow[];
    };
    expect(second.rows.find((r) => r.kind === "summaries")?.id).not.toBe(
      summary.id,
    );
    const [saved] =
      await sql()`SELECT data FROM summaries WHERE id=${summary.id}`;
    expect(JSON.stringify(saved.data)).toContain("Manual tweak");
    await mutate(owner, {
      id: randomUUID(),
      kind: "summaries",
      entityId: summary.id,
      baseRevision: 2,
      deleted: true,
      data: {},
    });
    const [{ count }] =
      await sql()`SELECT count(*)::int AS count FROM summaries WHERE owner=${owner} AND deleted=false`;
    expect(count).toBe(1);
  });
  it("provider failure preserves the source and existing summaries", async () => {
    process.env.OPENROUTER_API_KEY = "test-only";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("private provider body", { status: 429 })),
    );
    await mutate(owner, note());
    await expect(summarize(owner, randomUUID(), noteId, 1)).rejects.toThrow(
      "429",
    );
    const [saved] = await sql()`SELECT * FROM notes WHERE id=${noteId}`;
    expect(saved.revision).toBe(1);
    expect(JSON.stringify(saved.data)).toContain("Important source");
    const [{ count }] =
      await sql()`SELECT count(*)::int AS count FROM summaries WHERE owner=${owner}`;
    expect(count).toBe(0);
  });
  it("keeps offline summary edits when another device has regenerated", async () => {
    process.env.OPENROUTER_API_KEY = "test-only";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({ overview: "Overview", bullets: [] }),
              },
            },
          ],
        }),
      ),
    );
    await mutate(owner, note());
    const first = (await summarize(owner, randomUUID(), noteId, 1)) as {
      rows: RecordRow[];
    };
    const old = first.rows.find((r) => r.kind === "summaries")!;
    await summarize(owner, randomUUID(), noteId, 2);
    const result = await mutate(owner, {
      id: randomUUID(),
      kind: "summaries",
      entityId: old.id,
      baseRevision: 1,
      deleted: false,
      data: {
        ...old.data,
        document: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Offline summary edit", styles: {} },
            ],
          },
        ],
      },
    });
    expect(result.conflict).toBe(true);
    expect(
      result.rows.some((r) => r.id !== old.id && r.data.conflictOf === old.id),
    ).toBe(true);
    const [history] =
      await sql()`SELECT data FROM summaries WHERE id=${old.id}`;
    expect(JSON.stringify(history.data)).not.toContain("Offline summary edit");
  });
  it("recovers offline summary edits when the parent note was deleted", async () => {
    process.env.OPENROUTER_API_KEY = "test-only";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({ overview: "Overview", bullets: [] }),
              },
            },
          ],
        }),
      ),
    );
    await mutate(owner, note());
    const first = (await summarize(owner, randomUUID(), noteId, 1)) as {
      rows: RecordRow[];
    };
    const old = first.rows.find((r) => r.kind === "summaries")!;
    await mutate(owner, note({ baseRevision: 2, deleted: true }));
    const result = await mutate(owner, {
      id: randomUUID(),
      kind: "summaries",
      entityId: old.id,
      baseRevision: 1,
      deleted: false,
      data: {
        ...old.data,
        document: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Keep my edit", styles: {} }],
          },
        ],
      },
    });
    const recovered = result.rows.find(
      (r) => r.kind === "notes" && !r.deleted,
    )!;
    expect(recovered.id).not.toBe(noteId);
    expect(recovered.data.currentSummaryId).toBeTruthy();
    expect(
      result.rows.some(
        (r) =>
          r.kind === "summaries" &&
          !r.deleted &&
          r.data.noteId === recovered.id,
      ),
    ).toBe(true);
  });
});
