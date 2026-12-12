"use client";
import { isLoanKind, validateLoanRecord } from "./loans";
import { openDB, deleteDB, type IDBPDatabase } from "idb";
import {
  appendEvent,
  expenseStates,
  expenseSchema,
  personSchema,
  eventSchema,
} from "./expenses";
import type { ExpenseAction } from "./expenses";
import { prepareImage } from "./image-file";
import {
  type RecordRow,
  type Kind,
  type Mutation,
  type Data,
  SETTINGS_ID,
  defaults,
  noteContentChanged,
  noteVersion,
} from "./model";
type LocalImage = { id: string; blob: Blob; uploaded: boolean };
type QueueItem = Mutation & { order: number; beforeDelete?: Mutation };
let owner: string | null = null,
  connection: Promise<IDBPDatabase> | null = null;
let stopped = false;
const events =
  typeof window !== "undefined"
    ? new BroadcastChannel("aj-notes-events")
    : null;
const urls = new Map<string, string>();
export function notify() {
  window.dispatchEvent(new Event("notes-change"));
  events?.postMessage("changed");
}
events?.addEventListener("message", (e) => {
  if (e.data === "signout") {
    stopped = true;
    void connection?.then((db) => db.close());
    connection = null;
    window.dispatchEvent(new Event("notes-signout"));
  } else window.dispatchEvent(new Event("notes-change"));
});
export async function initialize(id: string) {
  owner = id;
  stopped = false;
  localStorage.setItem("aj-notes-owner", id);
  connection = openDB(`aj-notes-${id}`, 1, {
    upgrade(db) {
      db.createObjectStore("records", { keyPath: "key" });
      db.createObjectStore("outbox", { keyPath: "key" });
      db.createObjectStore("images", { keyPath: "id" });
      db.createObjectStore("meta");
    },
  });
  const db = await connection;
  for (const key of await db.getAllKeys("meta"))
    if (typeof key === "string" && key.startsWith("version-dirty:"))
      await checkpointNote(key.slice("version-dirty:".length));
}
async function database() {
  if (!connection || stopped) throw new Error("Sign in to access notes");
  return connection;
}
export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (!navigator.locks)
    throw new Error(
      "This browser needs Web Locks support for safe offline editing. Use a current browser.",
    );
  return navigator.locks.request(`aj-notes-${owner}`, fn);
}
export async function records(): Promise<RecordRow[]> {
  const db = await database();
  return (await db.getAll("records")).map(({ key: _, ...row }) => row);
}
export async function save(
  kind: Kind,
  id: string,
  data: Data,
  deleted = false,
  expectedRevision?: number,
) {
  return exclusive(async () => {
    const db = await database(),
      key = `${kind}:${id}`;
    const tx = db.transaction(["records", "outbox", "meta"], "readwrite");
    const current = (await tx.objectStore("records").get(key)) as
      RecordRow | undefined;
    const old = (await tx.objectStore("outbox").get(key)) as
      QueueItem | undefined;
    if (kind === "notes" && deleted && current?.data.locked) {
      await tx.done;
      throw new Error("Unlock this note before deleting it");
    }
    if (
      kind === "notes" &&
      !deleted &&
      (!current || noteContentChanged(current.data, data))
    )
      await tx.objectStore("meta").put(true, `version-dirty:${id}`);
    await tx.objectStore("records").put({
      key,
      id,
      kind,
      revision: expectedRevision ?? current?.revision ?? 0,
      data,
      deleted,
    });
    await tx.objectStore("outbox").put({
      key,
      id: crypto.randomUUID(),
      kind,
      entityId: id,
      baseRevision:
        old?.baseRevision ?? expectedRevision ?? current?.revision ?? 0,
      deleted,
      data,
      order: old?.order ?? Date.now(),
      beforeDelete:
        deleted &&
        kind === "notes" &&
        old &&
        !old.deleted &&
        old.data.locked === false
          ? old
          : old?.beforeDelete,
    });
    await tx.done;
    notify();
  });
}
// A durable dirty marker lets an interrupted tab close finish its checkpoint on reopening.
export async function checkpointNote(id: string) {
  await exclusive(async () => {
    const db = await database();
    const tx = db.transaction(["records", "outbox", "meta"], "readwrite");
    const dirtyKey = `version-dirty:${id}`;
    if (await tx.objectStore("meta").get(dirtyKey)) {
      const note = (await tx.objectStore("records").get(`notes:${id}`)) as
        RecordRow | undefined;
      if (note && !note.deleted) {
        const version = noteVersion(note);
        const key = `note_versions:${version.id}`;
        await tx.objectStore("records").put({ ...version, key });
        await tx.objectStore("outbox").put({
          key,
          id: crypto.randomUUID(),
          kind: version.kind,
          entityId: version.id,
          baseRevision: 0,
          data: version.data,
          deleted: false,
          order: Date.now(),
        });
      }
      await tx.objectStore("meta").delete(dirtyKey);
    }
    await tx.done;
  });
  notify();
}
// Financial records are append-only; commit related records and their outbox together.
export async function saveFinancial(
  items: {
    kind:
      | "people"
      | "expenses"
      | "expense_events"
      | "loan_people"
      | "loans"
      | "loan_events";
    id: string;
    data: Data;
  }[],
) {
  await exclusive(async () => {
    const db = await database();
    const tx = db.transaction(["records", "outbox"], "readwrite");
    void tx.done.catch(() => {}); // Validation may abort the transaction before awaiting completion.
    const rows = (await tx.objectStore("records").getAll()) as RecordRow[];
    let order = Math.max(
      Date.now(),
      ...((await tx.objectStore("outbox").getAll()) as QueueItem[]).map(
        (m) => m.order + 1,
      ),
    );
    for (const item of items) {
      const key = `${item.kind}:${item.id}`;
      if (await tx.objectStore("records").get(key)) {
        tx.abort();
        throw new Error("Financial records cannot be overwritten");
      }
      try {
        if (isLoanKind(item.kind)) {
          validateLoanRecord(item.kind, item.id, item.data, rows);
        } else {
          const schema =
            item.kind === "people"
              ? personSchema
              : item.kind === "expenses"
                ? expenseSchema
                : eventSchema;
          schema.parse(item.data);
          if (
            item.kind === "people" &&
            rows.some(
              (r) =>
                r.kind === "people" &&
                !r.data.syncError &&
                String(r.data.name).trim().toLowerCase() ===
                  String(item.data.name).trim().toLowerCase(),
            )
          )
            throw new Error(
              "This person already exists. Select the saved person.",
            );
          const personId =
            item.kind === "expenses"
              ? item.data.personId
              : item.kind === "expense_events" &&
                  (item.data.action as ExpenseAction).type === "edit"
                ? (item.data.action as Extract<ExpenseAction, { type: "edit" }>)
                    .details.personId
                : null;
          if (
            personId &&
            !rows.some(
              (r) =>
                r.kind === "people" && r.id === personId && !r.data.syncError,
            )
          )
            throw new Error("Select a saved person");
          if (item.kind === "expense_events") {
            const state = expenseStates(rows).find(
              (s) => s.id === item.data.entryId,
            );
            if (!state) throw new Error("Expense unavailable");
            appendEvent(state, item.id, item.data);
          }
        }
        const row: RecordRow = { ...item, revision: 0, deleted: false };
        rows.push(row);
        await tx.objectStore("records").put({ ...row, key });
        await tx.objectStore("outbox").put({
          key,
          id: crypto.randomUUID(),
          kind: item.kind,
          entityId: item.id,
          baseRevision: 0,
          deleted: false,
          data: item.data,
          order: order++,
        });
      } catch (error) {
        tx.abort();
        throw error;
      }
    }
    await tx.done;
  });
  notify();
}
export async function addExpenseEvent(
  entryId: string,
  action: ExpenseAction,
  previousId: string | null,
) {
  await saveFinancial([
    {
      kind: "expense_events",
      id: crypto.randomUUID(),
      data: {
        entryId,
        previousId,
        action,
        createdAt: new Date().toISOString(),
      },
    },
  ]);
}
export async function dismissFinancialRejection(row: RecordRow) {
  await exclusive(async () => {
    const db = await database();
    const key = `${row.kind}:${row.id}`;
    const current = await db.get("records", key);
    if (!current?.data.syncError)
      throw new Error("Only rejected changes can be dismissed");
    await db.put("records", {
      ...current,
      data: { ...current.data, rejectionDismissed: true },
    });
  });
  notify();
}
// Apply folder removal and its local note changes in one IndexedDB transaction.
export async function removeFolder(id: string, deleteNotes: boolean) {
  await exclusive(async () => {
    const db = await database();
    const tx = db.transaction(["records", "outbox"], "readwrite");
    const store = tx.objectStore("records");
    const rows = (await store.getAll()) as RecordRow[];
    const folder = rows.find(
      (r) => r.kind === "folders" && r.id === id && !r.deleted,
    );
    if (!folder) throw new Error("Folder unavailable");
    const children = rows.filter(
      (r) => r.kind === "notes" && !r.deleted && r.data.folderId === id,
    );
    if (children.some((row) => row.data.locked)) {
      await tx.done;
      throw new Error("Unlock all notes in this folder before deleting it");
    }
    for (const row of [folder, ...children]) {
      const deleted = row.kind === "folders" || deleteNotes;
      const data =
        row.kind === "folders"
          ? { deleteNotes }
          : deleted
            ? row.data
            : { ...row.data, folderId: null };
      const key = `${row.kind}:${row.id}`;
      const old = (await tx.objectStore("outbox").get(key)) as
        QueueItem | undefined;
      await store.put({ ...row, key, data, deleted });
      // Folder mutation handles children atomically on the server. Preserve queued
      // note edits, but move them out first when keeping notes.
      if (row.kind === "folders" || deleteNotes || old) {
        await tx.objectStore("outbox").put({
          key,
          id: crypto.randomUUID(),
          kind: row.kind,
          entityId: row.id,
          baseRevision: old?.baseRevision ?? row.revision,
          data,
          deleted,
          order: old?.order ?? Date.now(),
          beforeDelete:
            deleted &&
            row.kind === "notes" &&
            old &&
            !old.deleted &&
            old.data.locked === false
              ? old
              : old?.beforeDelete,
        });
      }
    }
    await tx.done;
  });
  notify();
}
export async function putImage(file: Blob): Promise<string> {
  file = await prepareImage(file);
  const id = crypto.randomUUID();
  await exclusive(async () => {
    await (await database()).put("images", { id, blob: file, uploaded: false });
    notify();
  });
  return `/api/images/${id}`;
}
export async function importImage(value: string): Promise<string> {
  const url = new URL(value.trim(), location.origin);
  if (
    url.origin === location.origin &&
    /^\/api\/images\/[a-f0-9-]{36}$/.test(url.pathname)
  ) {
    await imageURL(url.pathname);
    return url.pathname;
  }
  const response = await api("image-import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: url.href }),
  });
  return putImage(await response.blob());
}
export async function imageURL(path: string): Promise<string> {
  if (!path) return ""; // Empty image blocks have no attachment to resolve yet.
  const match = path.match(/^\/api\/images\/([a-f0-9-]{36})$/);
  if (!match)
    throw new Error("Image is not stored locally. Paste or upload it again.");
  if (urls.has(match[1])) return urls.get(match[1])!;
  const image = (await (await database()).get("images", match[1])) as
    LocalImage | undefined;
  if (!image)
    throw new Error(
      "Image not downloaded. Connect and sync, or upload it again.",
    );
  const url = URL.createObjectURL(image.blob);
  urls.set(match[1], url);
  return url;
}
export async function api(path: string, init?: RequestInit) {
  const res = await fetch(`/api/${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(path === "summarize" ? 55000 : 15000),
  });
  if (res.status === 401)
    throw new Error("Your session expired. Sign in again before syncing.");
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res;
}
export async function pending() {
  const db = await database();
  return (
    (await db.count("outbox")) +
    (await db.getAll("images")).filter((i: LocalImage) => !i.uploaded).length
  );
}
export async function sync(progress: (message: string) => void) {
  // A separate coordinator lock serializes network workers without delaying local edits.
  return navigator.locks.request(`aj-notes-sync-${owner}`, async () => {
    if (!navigator.onLine)
      throw new Error("Offline — changes are saved on this device");
    await api("identity");
    const db = await database();
    const images = await exclusive(
      async () => (await db.getAll("images")) as LocalImage[],
    );
    for (const image of images.filter((i) => !i.uploaded)) {
      progress("Uploading images…");
      await api(`images/${image.id}`, {
        method: "PUT",
        headers: { "Content-Type": image.blob.type },
        body: image.blob,
      });
      await exclusive(async () => {
        await db.put("images", { ...image, uploaded: true });
      });
    }
    // Create destination folders first, upload moves before deleting source
    // folders, and send individual tombstones after the folder transaction.
    const priority = (m: QueueItem) =>
      m.kind === "note_versions"
        ? 4
        : m.kind === "folders"
          ? m.deleted
            ? 2
            : 0
          : m.deleted
            ? 3
            : 1;
    const queue = await exclusive(async () =>
      ((await db.getAll("outbox")) as QueueItem[]).sort(
        (a, b) => priority(a) - priority(b) || a.order - b.order,
      ),
    );
    // Preserve an explicit queued unlock when a following delete replaces it.
    // Flush these before folder deletion too, since the folder checks all children.
    for (const m of queue) {
      if (!m.beforeDelete) continue;
      const result = await (
        await api("sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...m.beforeDelete,
            data: { ...m.beforeDelete.data, conflictVersions: undefined },
          }),
        })
      ).json();
      const unlocked = (result.rows as RecordRow[]).find(
        (r) => r.kind === "notes" && r.id === m.entityId,
      );
      if (!unlocked || unlocked.data.locked)
        throw new Error(
          "The note was locked on another device. Sync and unlock it again before deleting.",
        );
      m.baseRevision = unlocked.revision;
      m.beforeDelete = undefined;
      await exclusive(async () => {
        const tx = db.transaction("outbox", "readwrite");
        const pending = await tx.store.get(`notes:${m.entityId}`);
        if (pending?.id === m.id) await tx.store.put(m);
        await tx.done;
      });
    }
    for (const m of queue) {
      const references = new Set(
        [
          ...JSON.stringify(m.data.document || []).matchAll(
            /\/api\/images\/([a-f0-9-]{36})/g,
          ),
        ].map((match) => match[1]),
      );
      for (const id of references) {
        const image = (await db.get("images", id)) as LocalImage | undefined;
        if (image && !image.uploaded) {
          progress("Uploading images…");
          await api(`images/${image.id}`, {
            method: "PUT",
            headers: { "Content-Type": image.blob.type },
            body: image.blob,
          });
          await exclusive(async () => {
            await db.put("images", { ...image, uploaded: true });
          });
        }
      }
      progress("Saving changes…");
      const result = await (
        await api("sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // History is server-owned and can be much larger than the edited document.
          body: JSON.stringify({
            ...m,
            data: { ...m.data, conflictVersions: undefined },
          }),
        })
      ).json();
      if (result.rejected) {
        await exclusive(async () => {
          const key = `${m.kind}:${m.entityId}`;
          const tx = db.transaction(["records", "outbox"], "readwrite");
          const record = await tx.objectStore("records").get(key);
          if (record)
            await tx.objectStore("records").put({
              ...record,
              data: { ...record.data, syncError: result.rejected },
            });
          await tx.objectStore("outbox").delete(key);
          await tx.done;
        });
        notify();
        continue;
      }
      await exclusive(async () => {
        const key = `${m.kind}:${m.entityId}`;
        const tx = db.transaction(["records", "outbox"], "readwrite");
        const pending = (await tx.objectStore("outbox").get(key)) as
          QueueItem | undefined;
        const newer = pending && pending.id !== m.id;
        for (const row of result.rows as RecordRow[]) {
          const rowKey = `${row.kind}:${row.id}`;
          const queued = await tx.objectStore("outbox").get(rowKey);
          if (!queued || queued.id === m.id)
            await tx.objectStore("records").put({ ...row, key: rowKey });
        }
        if (newer) {
          const rows = result.rows as RecordRow[];
          const target =
            rows.find(
              (r) =>
                r.kind === m.kind &&
                r.data.conflictOf === m.entityId &&
                !r.deleted,
            ) || rows.find((r) => r.kind === m.kind && r.id === m.entityId);
          if (target && !target.deleted) {
            const nextKey = `${target.kind}:${target.id}`;
            const data = {
              ...pending.data,
              conflictVersions: target.data.conflictVersions,
              ...(target.id !== m.entityId ? { conflictOf: m.entityId } : {}),
              ...(m.kind === "notes"
                ? { currentSummaryId: target.data.currentSummaryId ?? null }
                : {}),
            };
            await tx.objectStore("outbox").delete(key);
            await tx.objectStore("outbox").put({
              ...pending,
              key: nextKey,
              entityId: target.id,
              baseRevision: target.revision,
              data,
            });
            await tx
              .objectStore("records")
              .put({ ...target, key: nextKey, data, deleted: pending.deleted });
            if (target.id !== m.entityId) {
              const original = rows.find((r) => r.id === m.entityId);
              if (original)
                await tx.objectStore("records").put({ ...original, key });
            }
          }
        } else await tx.objectStore("outbox").delete(key);
        await tx.done;
      });
    }
    let cursor = (await db.get("meta", "cursor")) || 0,
      more = true,
      total = 0;
    while (more) {
      const result = await (await api(`sync?cursor=${cursor}`)).json();
      for (const change of result.changes) {
        const row = change.payload;
        if (row.kind === "images") {
          if (!(await db.get("images", row.id))) {
            progress(`Downloading notes, expenses and images… ${++total}`);
            const blob = await (await api(`images/${row.id}`)).blob();
            await exclusive(async () => {
              await db.put("images", { id: row.id, blob, uploaded: true });
            });
          }
        } else
          await exclusive(async () => {
            const key = `${row.kind}:${row.id}`;
            const tx = db.transaction(["records", "outbox"], "readwrite");
            if (!(await tx.objectStore("outbox").get(key)))
              await tx.objectStore("records").put({ ...row, key });
            await tx.done;
          });
        await db.put("meta", change.seq, "cursor");
      }
      cursor = result.cursor;
      more = result.more;
    }
    await db.put("meta", new Date().toISOString(), "complete");
    notify();
  });
}
export async function generate(
  note: RecordRow,
  progress: (message: string) => void,
) {
  await sync(progress);
  const jobKey = `generation:${note.id}`;
  const job = await exclusive(async () => {
    const db = await database();
    if (await db.get("outbox", `notes:${note.id}`))
      throw new Error(
        "The note changed during sync. Sync and summarize again.",
      );
    const current = (await db.get("records", `notes:${note.id}`)) as RecordRow;
    const old = await db.get("meta", jobKey);
    const job = old
      ? old
      : {
          id: crypto.randomUUID(),
          noteId: note.id,
          revision: current.revision,
        };
    await db.put("meta", job, jobKey);
    return job;
  });
  let result: { rows: RecordRow[] };
  try {
    result = await (
      await api("summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(job),
      })
    ).json();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("Sync the note before summarizing")
    )
      await exclusive(async () => {
        await (await database()).delete("meta", jobKey);
      });
    throw error;
  }
  await exclusive(async () => {
    const db = await database();
    const tx = db.transaction(["records", "outbox", "meta"], "readwrite");
    for (const row of result.rows as RecordRow[]) {
      const key = `${row.kind}:${row.id}`;
      const existing = (await tx.objectStore("records").get(key)) as
        RecordRow | undefined;
      if (
        !(await tx.objectStore("outbox").get(key)) &&
        (!existing || row.revision >= existing.revision)
      )
        await tx.objectStore("records").put({ ...row, key });
    }
    await tx.objectStore("meta").delete(jobKey);
    await tx.done;
    notify();
  });
  if (await pending()) await sync(progress);
}
export async function settings() {
  return (
    (await records()).find((r) => r.kind === "settings" && !r.deleted)?.data ||
    defaults
  );
}
export async function clearLocal() {
  await exclusive(async () => {
    stopped = true;
    const id = owner;
    const db = await connection;
    db?.close();
    connection = null;
    localStorage.removeItem("aj-notes-owner");
    events?.postMessage("signout");
    if (id) await deleteDB(`aj-notes-${id}`);
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    for (const key of await caches.keys())
      if (key.startsWith("aj-notes")) await caches.delete(key);
  });
}
export { SETTINGS_ID };
