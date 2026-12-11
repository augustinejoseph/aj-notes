"use client";
import { hapticFeedback } from "@/lib/haptics";
import { Dropdown } from "./dropdown";
import { useEffect, useState, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { MantineProvider, Popover } from "@mantine/core";
import { usePathname } from "next/navigation";
import Expenses from "./expenses";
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
  const [isSyncing, setIsSyncing] = useState(false);
  const [folderMenu, setFolderMenu] = useState(false);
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
  const pathname = usePathname();
  const active = pathname.startsWith("/notes/") ? pathname.split("/")[2] : null;
  const showSettings = pathname === "/settings";
  const showExpenses = pathname === "/expenses";
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
    setFolderMenu(false);
  }, [pathname]);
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
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  function moveNote(row: RecordRow, folderId: string | null) {
    const data = latest.current.get(row.id) || row.data;
    if (data.folderId === folderId) return;
    edit(row, { ...data, folderId });
    if (folderId) setExpanded((old) => new Set([...old, folderId]));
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
  }
  function setActive(id: string | null) {
    navigate(id ? `/notes/${id}` : "/");
  }
  function closeSettings() {
    navigate(lastNote.current ? `/notes/${lastNote.current}` : "/");
  }
  useEffect(() => {
    if (active) lastNote.current = active;
  }, [active]);
  const shellReady = useRef(false);
  const syncing = useRef(false),
    alive = useRef(true),
    writes = useRef(Promise.resolve()),
    latest = useRef(new Map<string, Data>());
  const reload = useCallback(async () => {
    try {
      await writes.current;
      const stored = await local.records();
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
          ? `Synced · ${reviewCount} expense changes need review`
          : (await local.pending()) > 0
            ? "Saved locally · more changes awaiting sync"
            : shellReady.current
              ? "All notes, expenses and images available offline"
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
  const note = notes.find((r) => r.id === active);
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
    latest.current.set(row.id, data);
    setRows((old) =>
      old.map((r) => (r.id === row.id ? { ...r, data, deleted } : r)),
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
        await local.save("notes", id, {
          title: "",
          folderId,
          document: [],
          schemaVersion: 1,
          currentSummaryId: null,
        });
        await reload();
        setStatus("Saved on this device · awaiting sync");
        setActive(id);
        setTab("original");
        setHistory(null);
        if (folderId) setExpanded((old) => new Set([...old, folderId]));
      });
    } finally {
      setCreatingNote(false);
    }
  }
  async function summarize() {
    if (!note) return;
    setBusy(true);
    await run(async () => {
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
      message: `“${noteTitle(row.data)}” and all its summaries will be deleted.`,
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
      className={`shell tidy-shell ${showExpenses || showSettings ? "single-section" : ""} ${active ? "has-active-note" : ""}`}
    >
      {!active && (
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
              href="/"
              onClick={(e) => {
                e.preventDefault();
                setActive(null);
              }}
            >
              {showExpenses ? "Expenses" : showSettings ? "Settings" : "Notes"}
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
              aria-current={!showExpenses && !showSettings ? "page" : undefined}
              onClick={() => navigate("/")}
            >
              Notes
            </button>
            <button
              aria-current={showExpenses ? "page" : undefined}
              onClick={() => navigate("/expenses")}
            >
              Expenses
            </button>
          </nav>
        </>
      )}
      {!active && !showExpenses && !showSettings && (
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
            onClick={() => navigate("/expenses")}
          >
            Review rejected expense changes →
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
      <Modal
        open={menuOpen}
        title="AJ Notes"
        close={() => setMenuOpen(false)}
        className="app-drawer"
      >
        <nav aria-label="Main navigation">
          <button
            className={!showExpenses && !showSettings ? "selected" : ""}
            onClick={() => navigate("/")}
          >
            <span className="drawer-icon">
              <NotesIcon />
            </span>{" "}
            Notes
          </button>
          <div className="drawer-folders" role="group" aria-label="Folders">
            <button
              className={folder === "all" ? "selected" : ""}
              onClick={() => {
                setFolder("all");
                navigate("/");
              }}
            >
              All <span>{notes.length}</span>
            </button>
            <button
              className={`${folder === "unfiled" ? "selected" : ""} ${dropTarget === "unfiled" ? "drop-target" : ""}`}
              {...dropProps("unfiled")}
              onClick={() => {
                setFolder("unfiled");
                navigate("/");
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
                      setExpanded((old) => new Set([...old, id]));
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
                    className="folder-toggle"
                    aria-label={`${expanded.has(f.id) ? "Collapse" : "Expand"} ${f.data.title}`}
                    aria-expanded={expanded.has(f.id)}
                    aria-controls={`folder-${f.id}`}
                    onClick={() =>
                      setExpanded((old) => {
                        const next = new Set(old);
                        if (next.has(f.id)) next.delete(f.id);
                        else next.add(f.id);
                        return next;
                      })
                    }
                  >
                    {expanded.has(f.id) ? "▾" : "▸"}
                  </button>
                  <button
                    className={`folder-name ${folder === f.id ? "selected" : ""}`}
                    onClick={() => {
                      setFolder(f.id);
                      navigate("/");
                    }}
                  >
                    <ActionIcon name="folder" /> {f.data.title}
                  </button>
                </div>
                <div
                  id={`folder-${f.id}`}
                  className="folder-notes"
                  hidden={!expanded.has(f.id)}
                >
                  {notes
                    .filter((n) => n.data.folderId === f.id)
                    .map((n) => (
                      <button
                        key={n.id}
                        className={active === n.id ? "selected" : ""}
                        draggable
                        onDragStart={(e) => dragNote(e, n.id)}
                        onDragEnd={() => setDropTarget(null)}
                        onClick={() => {
                          setActive(n.id);
                          setTab("original");
                          setHistory(null);
                        }}
                      >
                        {noteTitle(n.data)}
                      </button>
                    ))}
                  {!notes.some((n) => n.data.folderId === f.id) && (
                    <small>No notes. Drop a note here.</small>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            className={showExpenses ? "selected" : ""}
            onClick={() => navigate("/expenses")}
          >
            <ActionIcon name="expense" /> Expenses
          </button>
          <hr />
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
      {!showExpenses && !showSettings && (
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
        {!showExpenses && !showSettings && active && !note && (
          <button className="notes-back" onClick={() => setActive(null)}>
            ← Notes
          </button>
        )}
        {showExpenses ? (
          <Expenses rows={rows} reload={reload} />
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
                <button
                  aria-label={busy ? "Summarizing" : "Summarize"}
                  title="Summarize"
                  disabled={busy}
                  onClick={() => void summarize()}
                >
                  <span aria-hidden="true">✧</span>
                  <span className="summarize-label">
                    {busy ? "Summarizing…" : "Summarize"}
                  </span>
                </button>
                <button
                  className="danger"
                  aria-label="Delete note"
                  title="Delete note"
                  onClick={() => deleteNote(note)}
                >
                  <TrashIcon />
                </button>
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
            <div className="tabs" role="tablist" aria-label="Note versions">
              <button
                role="tab"
                aria-selected={tab === "original"}
                onClick={() => setTab("original")}
              >
                Original
              </button>
              <button
                role="tab"
                aria-selected={tab === "summary"}
                onClick={() => {
                  setTab("summary");
                  setHistory(null);
                }}
              >
                Summary
              </button>
            </div>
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
