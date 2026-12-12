"use client";
import { swipeSection } from "@/lib/workspace-swipe";
import { hapticFeedback } from "@/lib/haptics";
import { Dropdown } from "./dropdown";
import { useEffect, useState, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { MantineProvider, Popover } from "@mantine/core";
import { usePathname } from "next/navigation";
import Expenses from "./expenses";
import Loans from "./loans";
import { Modal } from "./modal";
import { ActionIcon } from "./action-icon";
import { InputDialog } from "./input-dialog";
import type { ComponentProps, DragEvent } from "react";
import { ConfirmDialog } from "./confirm-dialog";
import { signIn, signOut } from "next-auth/react";
import { AppLauncher } from "@ajoseph/app-launcher";
import * as local from "@/lib/local";
import { TrashIcon } from "./trash-icon";
import { prepareOfflineShell } from "@/lib/offline-shell";
import {
  defaults,
  hasNoteContent,
  plainText,
  noteTitle,
  type RecordRow,
  type Data,
} from "@/lib/model";
const Editor = dynamic(() => import("./editor"), {
  ssr: false,
  loading: () => <p>Opening editor…</p>,
});
function NotesIcon() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6" />
    </svg>
  );
}
export default function Workspace() {
  const [ready, setReady] = useState(false),
    [login, setLogin] = useState(false),
    [signingIn, setSigningIn] = useState(false),
    [rows, setRows] = useState<RecordRow[]>([]),
    [folder, setFolder] = useState("all"),
    [search, setSearch] = useState(""),
    [tab, setTab] = useState<"original" | "summary">("original"),
    [history, setHistory] = useState<string | null>(null),
    [status, setStatus] = useState("Opening your notes…"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [count, setCount] = useState(0);
  const [creatingNote, setCreatingNote] = useState(false);
  const [draft, setDraft] = useState<RecordRow | null>(null);
  const draftId = useRef<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [folderMenu, setFolderMenu] = useState(false);
  const [noteMenu, setNoteMenu] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState<string | null>(null);
  const [account, setAccount] = useState<{ name?: string; email?: string }>({});
  useEffect(() => {
    function feedback(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest(
        'button, a[href], [role="option"], input[type="checkbox"], [role="combobox"]',
      );
      if (control && !control.matches(':disabled, [aria-disabled="true"]'))
        hapticFeedback();
    }
    document.addEventListener("click", feedback, { capture: true });
    return () =>
      document.removeEventListener("click", feedback, { capture: true });
  }, []);
  const route = usePathname();
  const [pathname, setPathname] = useState(route);
  useEffect(() => {
    // Read the browser URL for cached offline shells and native back/forward navigation.
    const update = () => setPathname(window.location.pathname);
    update();
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, [route]);
  const active = pathname.startsWith("/notes/") ? pathname.split("/")[2] : null;
  const showSettings = pathname === "/settings";
  const showExpenses =
    pathname === "/expenses" || pathname.startsWith("/expenses/");
  const showLoans = pathname === "/loans" || pathname.startsWith("/loans/");
  const selectedLoan = showLoans ? pathname.split("/")[2] || null : null;
  const selectedExpense = showExpenses ? pathname.split("/")[2] || null : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    setMenuOpen(false);
    setFolderMenu(false);
    setNoteMenu(false);
    setHistoryOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (draftId.current && active !== draftId.current) {
      if (lastNote.current === draftId.current) lastNote.current = null;
      draftId.current = null;
      setDraft(null);
    }
  }, [active]);
  const lastNote = useRef<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    label: string;
    action: (checked: boolean) => void | Promise<void>;
    checkboxLabel?: string;
  } | null>(null);
  const [inputDialog, setInputDialog] = useState<Omit<
    ComponentProps<typeof InputDialog>,
    "close"
  > | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  function moveNote(row: RecordRow, folderId: string | null) {
    const data = latest.current.get(row.id) || row.data;
    if (data.folderId === folderId) return;
    edit(row, { ...data, folderId });
  }
  function dragNote(e: DragEvent, id: string) {
    e.dataTransfer.setData("application/x-aj-note", id);
    e.dataTransfer.effectAllowed = "move";
  }
  function dropProps(id: string) {
    return {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes("application/x-aj-note")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setDropTarget(id);
      },
      onDragLeave: (e: DragEvent) => {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          setDropTarget(null);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setDropTarget(null);
        const row = notes.find(
          (n) => n.id === e.dataTransfer.getData("application/x-aj-note"),
        );
        if (row) moveNote(row, id === "unfiled" ? null : id);
      },
    };
  }
  function askMove(row: RecordRow) {
    setInputDialog({
      title: "Add to folder",
      label: "Folder",
      initialValue: row.data.folderId || "",
      options: [
        { value: "", label: "Unfiled" },
        ...folders.map((f) => ({
          value: f.id,
          label: f.data.title || "Untitled",
        })),
      ],
      action: async (value) => {
        moveNote(row, value || null);
        await writes.current;
      },
    });
  }
  function navigate(path: string) {
    setMenuOpen(false);
    window.history.pushState(null, "", path);
    setPathname(path);
  }
  function setActive(id: string | null) {
    navigate(id ? `/notes/${id}` : "/notes");
  }
  function closeSettings() {
    navigate(lastNote.current ? `/notes/${lastNote.current}` : "/notes");
  }
  useEffect(() => {
    if (active) lastNote.current = active;
  }, [active]);
  const shellReady = useRef(false);
  const syncing = useRef(false),
    alive = useRef(true),
    writes = useRef(Promise.resolve()),
    latest = useRef(new Map<string, Data>());
  useEffect(() => {
    if (!active || !ready) return;
    const checkpoint = () => {
      writes.current = writes.current
        .catch(() => {})
        .then(() => local.checkpointNote(active));
      void writes.current.catch((error) =>
        setError(`Could not save note version: ${String(error)}`),
      );
    };
    window.addEventListener("pagehide", checkpoint);
    return () => {
      window.removeEventListener("pagehide", checkpoint);
      checkpoint();
    };
  }, [active, ready]);
  const reload = useCallback(async () => {
    try {
      const pendingWrites = writes.current;
      await pendingWrites;
      const stored = await local.records();
      // A read started before a newer edit must not replace that edit in the editor.
      if (writes.current !== pendingWrites) return;
      latest.current = new Map(stored.map((row) => [row.id, row.data]));
      setRows(stored);
      setCount(await local.pending());
    } catch (e) {
      setError(String(e));
    }
  }, []);
  const doSync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    setIsSyncing(true);
    setStatus("Syncing…");
    try {
      await writes.current;
      await local.sync(setStatus);
      if (!shellReady.current) {
        try {
          await prepareOfflineShell();
          shellReady.current = true;
        } catch {
          // Asset preparation must not prevent records from syncing.
          shellReady.current = false;
        }
      }
      const reviewCount = (await local.records()).filter(
        (r) => r.data.syncError && !r.data.rejectionDismissed,
      ).length;
      setStatus(
        reviewCount
          ? `Synced · ${reviewCount} changes need review`
          : (await local.pending()) > 0
            ? "Saved locally · more changes awaiting sync"
            : shellReady.current
              ? "All notes, expenses, loans and images available offline"
              : "Data synced · offline download incomplete; use Sync to retry",
      );
      setError("");
    } catch (e) {
      setStatus(
        navigator.onLine
          ? "Sync needs attention"
          : "Offline · editing on this device",
      );
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      syncing.current = false;
      setIsSyncing(false);
      await reload();
    }
  }, [reload]);
  useEffect(() => {
    alive.current = true;
    const authError = new URLSearchParams(window.location.search).get("error");
    if (authError) {
      setError(
        authError === "AccessDenied"
          ? "Access denied. Choose the Google account allowed by this server’s ALLOWED_EMAIL setting. Google must also verify the account’s email. If the setting changed, restart the server and try again."
          : "Google sign-in failed. Please try again. If it continues, check the server’s authentication configuration.",
      );
    }
    const change = () => {
      void reload();
    };
    const signedOut = () => {
      setRows([]);
      setReady(false);
      setLogin(true);
      setStatus("Signed out");
    };
    window.addEventListener("notes-change", change);
    window.addEventListener("notes-signout", signedOut);
    void (async () => {
      try {
        let owner: string | null = null;
        try {
          const res = await fetch("/api/identity", {
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          });
          if (res.ok) {
            const identity = await res.json();
            owner = identity.owner;
            setAccount({ name: identity.name, email: identity.email });
          } else if (res.status === 401) {
            setLogin(true);
            setStatus("Sign in to open your notes");
            return;
          } else throw new Error("Identity service unavailable");
        } catch {
          owner = localStorage.getItem("aj-notes-owner");
          if (!owner) {
            setLogin(true);
            setStatus("Connect and sign in to get started");
            return;
          }
        }
        await local.initialize(owner!);
        if (!alive.current) return;
        await reload();
        if (!alive.current) return;
        setReady(true);
        void doSync();
        void navigator.storage?.persist?.();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive.current = false;
      window.removeEventListener("notes-change", change);
      window.removeEventListener("notes-signout", signedOut);
    };
  }, [reload, doSync]);
  useEffect(() => {
    if (!ready) return;
    const refresh = () => {
      void doSync();
    };
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 20000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [ready, doSync]);
  const notes = rows.filter((r) => r.kind === "notes" && !r.deleted),
    folders = rows.filter((r) => r.kind === "folders" && !r.deleted);
  const note =
    notes.find((r) => r.id === active) ||
    (draft?.id === active ? draft : undefined);
  const versions = rows
    .filter(
      (r) => r.kind === "summaries" && !r.deleted && r.data.noteId === active,
    )
    .sort((a, b) =>
      String(b.data.createdAt).localeCompare(String(a.data.createdAt)),
    );
  const summary = versions.find(
    (r) => r.id === (history || note?.data.currentSummaryId),
  );
  const settings =
    rows.find((r) => r.kind === "settings" && !r.deleted)?.data || defaults;
  const filtered = notes.filter(
    (n) =>
      (folder === "all" ||
        (folder === "unfiled"
          ? !n.data.folderId || !folders.some((f) => f.id === n.data.folderId)
          : n.data.folderId === folder)) &&
      `${n.data.title}\n${plainText(n.data.document)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  function edit(row: RecordRow, data: Data, deleted = false) {
    if (
      deleted &&
      row.kind === "notes" &&
      (latest.current.get(row.id) || row.data).locked
    ) {
      setError("Unlock this note before deleting it");
      return;
    }
    latest.current.set(row.id, data);
    if (draftId.current === row.id) {
      if (deleted) {
        draftId.current = null;
        setDraft(null);
        return;
      }
      if (!hasNoteContent(data)) {
        setDraft({ ...row, data });
        return;
      }
      draftId.current = null;
      setDraft(null);
    }
    setRows((old) =>
      old.some((r) => r.id === row.id)
        ? old.map((r) => (r.id === row.id ? { ...r, data, deleted } : r))
        : [...old, { ...row, data, deleted }],
    );
    setStatus("Saving on this device…");
    writes.current = writes.current
      .catch(() => {})
      .then(() => local.save(row.kind, row.id, data, deleted, row.revision))
      .then(() => {
        setStatus(
          navigator.onLine
            ? "Saved on this device · awaiting sync"
            : "Saved on this device · offline",
        );
      })
      .catch((e) => {
        setError(
          `Could not save on this device: ${String(e)}. Keep this tab open and copy your latest changes.`,
        );
        throw e;
      });
    void writes.current.catch(() => {});
  }
  async function run(fn: () => Promise<void>) {
    try {
      setError("");
      await writes.current;
      await fn();
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  async function createNote() {
    if (creatingNote) return;
    setCreatingNote(true);
    const folderId = folder === "all" || folder === "unfiled" ? null : folder;
    try {
      await run(async () => {
        const id = crypto.randomUUID();
        const row: RecordRow = {
          id,
          kind: "notes",
          revision: 0,
          deleted: false,
          data: {
            title: "",
            folderId,
            document: [],
            schemaVersion: 1,
            currentSummaryId: null,
          },
        };
        draftId.current = id;
        setDraft(row);
        setStatus("New note · not saved until it has content");
        setActive(id);
        setTab("original");
        setHistory(null);
      });
    } finally {
      setCreatingNote(false);
    }
  }
  async function summarize() {
    if (!note) return;
    setBusy(true);
    await run(async () => {
      if (draftId.current === note.id) return;
      await local.generate(note, setStatus);
      setTab("summary");
      setHistory(null);
      setStatus("Summary saved");
    });
    setBusy(false);
  }
  function deleteNote(row: RecordRow) {
    setConfirmation({
      title: "Delete note?",
      message: `“${noteTitle(row.data)}” will move to Trash. You can restore it later.`,
      label: "Delete",
      action: () => {
        edit(row, latest.current.get(row.id) || row.data, true);
        if (active === row.id) {
          lastNote.current = null;
          setActive(null);
        }
      },
    });
  }
  function logout() {
    setConfirmation({
      title: "Sign out?",
      message:
        count ||
        rows.some((r) => r.data.syncError && !r.data.rejectionDismissed)
          ? "Unsynced changes and expense changes needing review will be removed from this device."
          : "This device’s local copy will be removed.",
      label: "Sign out",
      action: () =>
        run(async () => {
          await local.clearLocal();
          await signOut({ callbackUrl: "/" });
        }),
    });
  }
  async function loginWithGoogle() {
    if (signingIn) return;
    setSigningIn(true);
    setError("");
    try {
      await signIn("google", { redirectTo: "/" });
    } catch {
      setError(
        "Unable to connect to Google. Check your connection and try again.",
      );
    } finally {
      setSigningIn(false);
    }
  }
  if (!ready)
    return (
      <main className="login" aria-busy={!login}>
        {login ? (
          <>
            <div className="login-apps">
              <AppLauncher
                currentApp="notes"
                registryUrl={
                  process.env.NEXT_PUBLIC_AJ_REGISTRY_URL || undefined
                }
                allowLocalhost={
                  process.env.NODE_ENV === "development" &&
                  process.env.NEXT_PUBLIC_AJ_LOCAL_DEVELOPMENT === "true"
                }
              />
            </div>
            <div className="wordmark">
              <NotesIcon /> AJ Notes
            </div>
            <h1>Welcome to AJ Notes</h1>
            <button
              className="primary"
              onClick={() => void loginWithGoogle()}
              disabled={signingIn}
              aria-busy={signingIn}
            >
              {signingIn && (
                <span className="login-spinner" aria-hidden="true" />
              )}
              {signingIn ? "Connecting to Google…" : "Continue with Google"}
            </button>
          </>
        ) : (
          <NotesIcon />
        )}
        <p role="status">{status}</p>
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
      </main>
    );
  return (
    <div
      onTouchStart={(event) => {
        swipeStart.current = null;
        if (
          active ||
          showLoans ||
          showSettings ||
          menuOpen ||
          inputDialog ||
          confirmation ||
          event.touches.length !== 1
        )
          return;
        if (
          event.target instanceof Element &&
          event.target.closest(
            'dialog, table, input, textarea, select, button, a, [role="dialog"], [role="combobox"], [contenteditable="true"]',
          )
        )
          return;
        const touch = event.touches[0];
        swipeStart.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchCancel={() => {
        swipeStart.current = null;
      }}
      onTouchEnd={(event) => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!start || event.touches.length || !event.changedTouches.length)
          return;
        const touch = event.changedTouches[0];
        const path = swipeSection(
          start,
          { x: touch.clientX, y: touch.clientY },
          showExpenses,
        );
        if (path) navigate(path);
      }}
      className={`shell tidy-shell ${showExpenses || showLoans || showSettings ? "single-section" : ""} ${active ? "has-active-note" : ""}`}
    >
      {!active && !(showLoans && selectedLoan) && (
        <>
          <header className="workspace-header">
            <button
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="dialog"
              onClick={() => setMenuOpen(true)}
            >
              ☰
            </button>
            <a
              className="header-brand"
              href="/notes"
              onClick={(e) => {
                e.preventDefault();
                setActive(null);
              }}
            >
              {showExpenses
                ? "Expenses"
                : showLoans
                  ? "Loans"
                  : showSettings
                    ? "Settings"
                    : "Notes"}
            </a>
            <div
              className="workspace-tools"
              role="group"
              aria-label="Workspace actions"
            >
              <button
                className={isSyncing ? "sync-button is-syncing" : "sync-button"}
                aria-busy={isSyncing}
                aria-label="Sync"
                title={count ? `Sync (${count} pending)` : "Sync"}
                onClick={() => void doSync()}
                disabled={busy || isSyncing}
              >
                <ActionIcon name="sync" />
              </button>
              <AppLauncher
                currentApp="notes"
                iconOnly
                registryUrl={
                  process.env.NEXT_PUBLIC_AJ_REGISTRY_URL || undefined
                }
                allowLocalhost={
                  process.env.NODE_ENV === "development" &&
                  process.env.NEXT_PUBLIC_AJ_LOCAL_DEVELOPMENT === "true"
                }
              />
            </div>
          </header>
          <nav className="workspace-switch" aria-label="Workspace sections">
            <button
              aria-current={
                !showExpenses && !showLoans && !showSettings
                  ? "page"
                  : undefined
              }
              onClick={() => navigate("/notes")}
            >
              Notes
            </button>
            <button
              aria-current={showExpenses ? "page" : undefined}
              onClick={() => navigate("/expenses")}
            >
              Expenses
            </button>
            <button
              aria-current={showLoans ? "page" : undefined}
              onClick={() => navigate("/loans")}
            >
              Loans
            </button>
          </nav>
        </>
      )}
      {!active && !showExpenses && !showLoans && !showSettings && (
        <button
          className="floating-add"
          aria-label="New note"
          title="New note"
          disabled={creatingNote}
          onClick={() => void createNote()}
        >
          <NotesIcon />
        </button>
      )}
      <div className="workspace-feedback">
        {rows.some((r) => r.data.syncError && !r.data.rejectionDismissed) && (
          <button
            className="review-expenses"
            onClick={() =>
              navigate(
                rows.some(
                  (r) =>
                    r.kind.startsWith("loan") &&
                    r.data.syncError &&
                    !r.data.rejectionDismissed,
                )
                  ? "/loans"
                  : "/expenses",
              )
            }
          >
            Review rejected changes →
          </button>
        )}
        <div className="sync-status sr-only" role="status">
          {status}
        </div>
        {error && (
          <div className="notice" role="alert">
            {error}{" "}
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
      </div>
      {trashOpen && (
        <Modal title="Trash" close={() => setTrashOpen(false)}>
          <p>Deleted notes stay here until you restore them.</p>
          {rows.filter(
            (r) => r.kind === "notes" && r.deleted && r.data.document,
          ).length === 0 && <p>No recoverable notes in Trash.</p>}
          {rows
            .filter((r) => r.kind === "notes" && r.deleted && r.data.document)
            .map((r) => (
              <div key={r.id}>
                <strong>{noteTitle(r.data)}</strong>
                <button
                  onClick={() =>
                    void run(async () => {
                      const folderId = folders.some(
                        (f) => f.id === r.data.folderId,
                      )
                        ? r.data.folderId
                        : null;
                      await local.save(
                        "notes",
                        r.id,
                        { ...r.data, folderId },
                        false,
                        r.revision,
                      );
                      setTrashOpen(false);
                      setTab("original");
                      setActive(r.id);
                    })
                  }
                >
                  Restore
                </button>
              </div>
            ))}
        </Modal>
      )}
      {historyOpen && note && (
        <Modal title="Edit history" close={() => setHistoryOpen(false)}>
          <p>Versions are saved when you leave a changed note.</p>
          {!rows.some(
            (r) => r.kind === "note_versions" && r.data.noteId === note.id,
          ) && <p>No saved edits yet.</p>}
          {rows
            .filter(
              (r) => r.kind === "note_versions" && r.data.noteId === note.id,
            )
            .sort((a, b) =>
              String(b.data.createdAt).localeCompare(String(a.data.createdAt)),
            )
            .map((version) => (
              <details
                key={version.id}
                data-version-id={version.id}
                onToggle={(event) => {
                  if (event.currentTarget.open) setPreviewVersion(version.id);
                }}
              >
                <summary>
                  {new Date(String(version.data.createdAt)).toLocaleString()} ·{" "}
                  {version.data.title || "Untitled"}
                </summary>
                {previewVersion === version.id && (
                  <Editor
                    key={version.id}
                    document={version.data.document || []}
                    readOnly
                    onChange={() => {}}
                    onError={setError}
                  />
                )}
                <button
                  onClick={() => {
                    edit(note, {
                      ...(latest.current.get(note.id) || note.data),
                      title: version.data.title,
                      document: version.data.document,
                    });
                    setHistoryOpen(false);
                    setTab("original");
                  }}
                >
                  Restore this version
                </button>
              </details>
            ))}
        </Modal>
      )}
      <Modal
        open={menuOpen}
        title="AJ Notes"
        close={() => setMenuOpen(false)}
        className="app-drawer"
      >
        <nav aria-label="Main navigation">
          <button
            className={
              !showExpenses && !showLoans && !showSettings ? "selected" : ""
            }
            onClick={() => navigate("/notes")}
          >
            <span className="drawer-icon">
              <NotesIcon />
            </span>{" "}
            Notes
          </button>
          <button
            className={showExpenses ? "selected" : ""}
            onClick={() => navigate("/expenses")}
          >
            <ActionIcon name="expense" /> Expenses
          </button>
          <button
            className={showLoans ? "selected" : ""}
            onClick={() => navigate("/loans")}
          >
            <ActionIcon name="loan" /> Loans
          </button>
          <div className="drawer-folders" role="group" aria-label="Folders">
            <button
              className={folder === "all" ? "selected" : ""}
              onClick={() => {
                setFolder("all");
                navigate("/notes");
              }}
            >
              All <span>{notes.length}</span>
            </button>
            <button
              className={`${folder === "unfiled" ? "selected" : ""} ${dropTarget === "unfiled" ? "drop-target" : ""}`}
              {...dropProps("unfiled")}
              onClick={() => {
                setFolder("unfiled");
                navigate("/notes");
              }}
            >
              Unfiled
            </button>
            <div className="section-label">
              FOLDERS{" "}
              <button
                aria-label="New folder"
                onClick={() =>
                  setInputDialog({
                    title: "New folder",
                    label: "Folder name",
                    maxLength: 200,
                    action: async (title) => {
                      await writes.current;
                      const id = crypto.randomUUID();
                      await local.save("folders", id, { title });
                      await reload();
                      setStatus("Saved on this device · awaiting sync");
                    },
                  })
                }
              >
                ＋
              </button>
            </div>
            {folders.map((f) => (
              <div
                className={`folder-group ${dropTarget === f.id ? "drop-target" : ""}`}
                key={f.id}
                {...dropProps(f.id)}
              >
                <div className="folder">
                  <button
                    className={`folder-name ${folder === f.id ? "selected" : ""}`}
                    onClick={() => {
                      setFolder(f.id);
                      navigate("/notes");
                    }}
                  >
                    <ActionIcon name="folder" /> {f.data.title}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <hr />
          <button
            onClick={() => {
              setMenuOpen(false);
              setTrashOpen(true);
            }}
          >
            <TrashIcon /> Trash
          </button>
          <button onClick={() => navigate("/settings")}>
            <ActionIcon name="settings" /> Settings
          </button>
        </nav>
        <div className="drawer-account">
          <div className="account-avatar" aria-hidden="true">
            {(account.name || account.email || "A").slice(0, 1).toUpperCase()}
          </div>
          <div className="account-details">
            <strong>{account.name || "Your account"}</strong>
            <span>{account.email || "Signed in on this device"}</span>
          </div>
          <button
            aria-label="Log out"
            title="Log out"
            onClick={() => {
              setMenuOpen(false);
              void logout();
            }}
          >
            <ActionIcon name="logout" />
          </button>
        </div>
      </Modal>
      {!showExpenses && !showLoans && !showSettings && (
        <div className="notes-panel">
          <div className="notes-filters">
            <input
              aria-label="Search notes"
              placeholder="Search notes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="folder-picker">
              <Dropdown
                aria-label="Filter by folder"
                action={{
                  label: "＋ Add folder",
                  onClick: () =>
                    setInputDialog({
                      title: "New folder",
                      label: "Folder name",
                      maxLength: 200,
                      action: async (title) => {
                        await writes.current;
                        const id = crypto.randomUUID();
                        await local.save("folders", id, { title });
                        await reload();
                        setFolder(id);
                        setStatus("Saved on this device · awaiting sync");
                      },
                    }),
                }}
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              >
                <option value="all">All folders</option>
                <option value="unfiled">Unfiled</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.data.title}
                  </option>
                ))}
              </Dropdown>
            </div>
          </div>
          <section className="note-list">
            {filtered.length ? (
              filtered.map((n) => (
                <div
                  key={n.id}
                  className={`note-row ${n.id === active ? "selected" : ""}`}
                  draggable
                  onDragStart={(e) => dragNote(e, n.id)}
                  onDragEnd={() => setDropTarget(null)}
                >
                  <button
                    className="note-item"
                    onClick={() => {
                      setActive(n.id);
                      setTab("original");
                      setHistory(null);
                    }}
                  >
                    <strong>{noteTitle(n.data)}</strong>
                    <p>
                      {plainText(n.data.document).slice(0, 320) || "Empty note"}
                    </p>
                    {n.data.conflictOf && (
                      <small>Conflict copy · compare with original</small>
                    )}
                  </button>
                  <span className="note-card-folder">
                    <ActionIcon name="folder" />
                    {folders.find((f) => f.id === n.data.folderId)?.data
                      .title || "Unfiled"}
                  </span>
                  <button
                    className="note-move"
                    aria-label={`Add ${noteTitle(n.data)} to folder`}
                    title="Add to folder"
                    onClick={() => askMove(n)}
                  >
                    <ActionIcon name="folder" />
                  </button>
                  <button
                    className="danger note-delete"
                    aria-label={`Delete ${noteTitle(n.data)}`}
                    title="Delete note"
                    onClick={() => deleteNote(n)}
                  >
                    <TrashIcon />
                  </button>
                </div>
              ))
            ) : (
              <p className="empty-list">No notes here yet.</p>
            )}
          </section>
        </div>
      )}
      <main className="main">
        {!showExpenses && !showLoans && !showSettings && active && !note && (
          <button className="notes-back" onClick={() => setActive(null)}>
            ← Notes
          </button>
        )}
        {showExpenses ? (
          <Expenses
            rows={rows}
            reload={reload}
            selected={selectedExpense}
            setSelected={(id) => navigate(id ? `/expenses/${id}` : "/expenses")}
          />
        ) : showLoans ? (
          <Loans
            rows={rows}
            reload={reload}
            selected={selectedLoan}
            setSelected={(id) => navigate(id ? `/loans/${id}` : "/loans")}
          />
        ) : showSettings ? (
          <Settings
            data={settings}
            close={closeSettings}
            save={(data) => {
              const row = rows.find((r) => r.kind === "settings") || {
                id: local.SETTINGS_ID,
                kind: "settings" as const,
                revision: 0,
                deleted: false,
                data: {},
              };
              if (!rows.includes(row)) setRows((old) => [...old, row]);
              edit(row, data);
              closeSettings();
            }}
          />
        ) : note ? (
          <article className="document">
            <header className="editor-heading">
              <button
                className="editor-back"
                aria-label="Back to notes"
                title="Back to notes"
                onClick={() => setActive(null)}
              >
                <ActionIcon name="back" />
              </button>
              <input
                className="title"
                maxLength={500}
                aria-label="Note title"
                value={note.data.title || ""}
                placeholder={noteTitle(note.data)}
                onChange={(e) =>
                  edit(note, {
                    ...(latest.current.get(note.id) || note.data),
                    title: e.target.value,
                  })
                }
              />
              <div className="editor-note-actions">
                <MantineProvider>
                  <Popover
                    opened={folderMenu}
                    onChange={setFolderMenu}
                    position="bottom-end"
                    floatingStrategy="fixed"
                    trapFocus
                    offset={8}
                    transitionProps={{
                      transition: "pop-top-right",
                      duration: 140,
                    }}
                  >
                    <Popover.Target>
                      <button
                        aria-label="Note folder"
                        title={
                          folders.find((f) => f.id === note.data.folderId)?.data
                            .title || "Unfiled"
                        }
                        aria-expanded={folderMenu}
                        onClick={() => setFolderMenu((open) => !open)}
                      >
                        <ActionIcon name="folder" />
                      </button>
                    </Popover.Target>
                    <Popover.Dropdown className="editor-folder-popup">
                      <div role="group" aria-label="Note folder">
                        {[
                          { id: "", data: { title: "Unfiled" } },
                          ...folders,
                        ].map((f) => (
                          <button
                            key={f.id}
                            aria-pressed={(note.data.folderId || "") === f.id}
                            onClick={() => {
                              moveNote(note, f.id || null);
                              setFolderMenu(false);
                            }}
                          >
                            <ActionIcon name="folder" />
                            {f.data.title}
                          </button>
                        ))}
                        <button
                          onClick={() => {
                            setFolderMenu(false);
                            setInputDialog({
                              title: "New folder",
                              label: "Folder name",
                              maxLength: 200,
                              action: async (title) => {
                                await writes.current;
                                const id = crypto.randomUUID();
                                await local.save("folders", id, { title });
                                await reload();
                                moveNote(note, id);
                                await writes.current;
                              },
                            });
                          }}
                        >
                          <span aria-hidden="true">＋</span> New folder
                        </button>
                      </div>
                    </Popover.Dropdown>
                  </Popover>
                </MantineProvider>
                {note.data.locked && (
                  <span
                    title="Protected from deletion"
                    aria-label="Note locked"
                  >
                    🔒
                  </span>
                )}
                <MantineProvider>
                  <Popover
                    opened={noteMenu}
                    onChange={setNoteMenu}
                    position="bottom-end"
                    floatingStrategy="fixed"
                    trapFocus
                  >
                    <Popover.Target>
                      <button
                        aria-label="Note actions"
                        title="Note actions"
                        aria-expanded={noteMenu}
                        onClick={() => setNoteMenu(!noteMenu)}
                      >
                        ⋯
                      </button>
                    </Popover.Target>
                    <Popover.Dropdown className="editor-folder-popup">
                      <div role="group" aria-label="Note actions">
                        <button
                          onClick={() => {
                            setTab(tab === "original" ? "summary" : "original");
                            setHistory(null);
                            setNoteMenu(false);
                          }}
                        >
                          {tab === "original"
                            ? "View summary"
                            : "View original"}
                        </button>
                        <button
                          disabled={busy || draftId.current === note.id}
                          onClick={() => {
                            setNoteMenu(false);
                            void summarize();
                          }}
                        >
                          {busy ? "Summarizing…" : "Summarize"}
                        </button>
                        <button
                          onClick={() => {
                            setNoteMenu(false);
                            void run(async () => {
                              setHistoryOpen(true);
                            });
                          }}
                        >
                          Edit history
                        </button>
                        <button
                          onClick={() => {
                            const data =
                              latest.current.get(note.id) || note.data;
                            edit(note, { ...data, locked: !data.locked });
                            setNoteMenu(false);
                          }}
                        >
                          {note.data.locked ? "Unlock note" : "Lock note"}
                        </button>
                        <button
                          className="danger"
                          disabled={Boolean(note.data.locked)}
                          title={
                            note.data.locked
                              ? "Unlock this note before deleting it"
                              : "Move to Trash"
                          }
                          onClick={() => {
                            setNoteMenu(false);
                            deleteNote(note);
                          }}
                        >
                          <TrashIcon /> Delete note
                        </button>
                      </div>
                    </Popover.Dropdown>
                  </Popover>
                </MantineProvider>
              </div>
            </header>
            {!!note.data.conflictVersions?.length && (
              <details className="notice">
                <summary>
                  Saved versions from other devices (
                  {note.data.conflictVersions.length})
                </summary>
                <p>
                  The last synced edit is shown. Previous conflicting edits are
                  saved here.
                </p>
                {note.data.conflictVersions.map((version) => (
                  <details key={version.revision}>
                    <summary>
                      {version.title || "Untitled"} · revision{" "}
                      {version.revision}
                    </summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>
                      {plainText(version.document)}
                    </pre>
                    <button
                      onClick={() => {
                        const current =
                          latest.current.get(note.id) || note.data;
                        edit(note, {
                          ...current,
                          title: version.title,
                          folderId: version.folderId,
                          document: version.document,
                          restoreConflictRevision: version.revision,
                        });
                      }}
                    >
                      Restore this version
                    </button>
                  </details>
                ))}
              </details>
            )}
            {note.data.conflictOf && (
              <div className="notice">
                This copy preserves conflicting edits.{" "}
                <button
                  onClick={() => {
                    setActive(note.data.conflictOf!);
                    setTab("original");
                    setHistory(null);
                  }}
                >
                  View original
                </button>
                <button
                  onClick={() =>
                    edit(note, { ...note.data, conflictOf: undefined })
                  }
                >
                  Keep this copy
                </button>
              </div>
            )}
            {tab === "original" ? (
              <Editor
                key={`original:${note.id}`}
                document={note.data.document || []}
                onChange={(document) =>
                  edit(note, {
                    ...(latest.current.get(note.id) || note.data),
                    document,
                  })
                }
                onError={setError}
              />
            ) : (
              <>
                <div className="summary-controls">
                  <label>
                    Version{" "}
                    <Dropdown
                      value={history || "current"}
                      onChange={(e) =>
                        setHistory(
                          e.target.value === "current" ? null : e.target.value,
                        )
                      }
                    >
                      <option value="current">Current summary</option>
                      {versions
                        .filter((s) => s.id !== note.data.currentSummaryId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.data.conflictOf ? "Conflict copy · " : ""}
                            {new Date(
                              String(s.data.createdAt),
                            ).toLocaleString()}
                          </option>
                        ))}
                    </Dropdown>
                  </label>
                  {summary && (
                    <button
                      className="danger"
                      aria-label="Delete summary version"
                      title="Delete summary version"
                      onClick={() => {
                        setConfirmation({
                          title: "Delete summary?",
                          message:
                            "This summary version will be deleted. Other versions will be kept.",
                          label: "Delete",
                          action: () => {
                            edit(summary, summary.data, true);
                            setHistory(null);
                          },
                        });
                      }}
                    >
                      <TrashIcon />
                    </button>
                  )}
                </div>
                {summary ? (
                  <>
                    {JSON.stringify(summary.data.sourceSnapshot) !==
                      JSON.stringify(note.data.document) && (
                      <p className="notice">
                        The original has changed since this summary was
                        generated.
                      </p>
                    )}
                    {history && (
                      <p className="muted">Previous version · read only</p>
                    )}
                    <Editor
                      key={`summary:${summary.id}`}
                      document={summary.data.document || []}
                      readOnly={Boolean(history)}
                      onChange={(document) => {
                        if (!history)
                          edit(summary, {
                            ...(latest.current.get(summary.id) || summary.data),
                            document,
                          });
                      }}
                      onError={setError}
                    />
                    <details>
                      <summary>Generation details and source</summary>
                      <p>Model: {summary.data.model}</p>
                      <p>{summary.data.instructions}</p>
                      <pre>{plainText(summary.data.sourceSnapshot)}</pre>
                    </details>
                  </>
                ) : (
                  <div className="empty">
                    <p>No summary</p>
                  </div>
                )}
              </>
            )}
          </article>
        ) : (
          <div className="empty welcome">
            <h1>{active ? "Note not found" : "Notes"}</h1>
            <button
              className="primary"
              disabled={creatingNote}
              onClick={() => void createNote()}
            >
              ＋ Write a note
            </button>
          </div>
        )}
      </main>
      {inputDialog && (
        <InputDialog {...inputDialog} close={() => setInputDialog(null)} />
      )}
      {confirmation && (
        <ConfirmDialog {...confirmation} close={() => setConfirmation(null)} />
      )}
    </div>
  );
}
function Settings({
  data,
  close,
  save,
}: {
  data: Data;
  close: () => void;
  save: (data: Data) => void;
}) {
  const [model, setModel] = useState(String(data.model)),
    [instructions, setInstructions] = useState(String(data.instructions));
  return (
    <section className="settings-page" aria-labelledby="settings-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save({ model: model.trim(), instructions: instructions.trim() });
        }}
      >
        <div className="dialog-top">
          <h2 id="settings-title">Settings</h2>
          <button type="button" aria-label="Close settings" onClick={close}>
            ×
          </button>
        </div>
        {data.conflictingSettings &&
        typeof data.conflictingSettings === "object" ? (
          <div className="notice">
            Conflicting preferences were kept as a draft.{" "}
            <button
              type="button"
              onClick={() => {
                const draft = data.conflictingSettings as Data;
                setModel(String(draft.model));
                setInstructions(String(draft.instructions));
              }}
            >
              Use saved draft
            </button>
          </div>
        ) : null}
        <label htmlFor="model">OpenRouter model</label>
        <input
          id="model"
          required
          maxLength={200}
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
        <label htmlFor="instructions">Summary instructions</label>
        <textarea
          id="instructions"
          required
          rows={9}
          maxLength={10000}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <button className="primary">Save settings</button>
      </form>
    </section>
  );
}
