export function ActionIcon({
  name,
}: {
  name:
    | "loan"
    | "person"
    | "principal"
    | "interest"
    | "calendar"
    | "settings"
    | "logout"
    | "sync"
    | "folder"
    | "expense"
    | "back"
    | "undo"
    | "redo"
    | "checklist"
    | "bullets"
    | "numbers"
    | "align";
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "loan" ? (
        <>
          <path d="m3 9 9-6 9 6M3 21h18M5 10v8M10 10v8M15 10v8M20 10v8" />
        </>
      ) : name === "person" ? (
        <>
          <circle cx="12" cy="7" r="4" />
          <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
        </>
      ) : name === "principal" ? (
        <>
          <path d="M4 5h16v14H4zM8 15l3-4 3 2 3-5" />
        </>
      ) : name === "interest" ? (
        <>
          <path d="m6 18 12-12" />
          <circle cx="7" cy="7" r="3" />
          <circle cx="17" cy="17" r="3" />
        </>
      ) : name === "calendar" ? (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v4M17 3v4M3 11h18M8 16h3" />
        </>
      ) : name === "back" ? (
        <path d="m12 5-7 7 7 7M5 12h15" />
      ) : name === "undo" ? (
        <path d="m9 5-5 5 5 5M4 10h10a6 6 0 0 1 0 12" />
      ) : name === "redo" ? (
        <path d="m15 5 5 5-5 5M20 10H10a6 6 0 0 0 0 12" />
      ) : name === "checklist" ? (
        <>
          <rect x="3" y="5" width="7" height="7" rx="1" />
          <path d="m4.5 8.5 1.5 1.5 2.5-3M14 7h7M14 11h7M3 17h18" />
        </>
      ) : name === "bullets" ? (
        <>
          <path d="M9 6h12M9 12h12M9 18h12" />
          <circle cx="4" cy="6" r="1" />
          <circle cx="4" cy="12" r="1" />
          <circle cx="4" cy="18" r="1" />
        </>
      ) : name === "numbers" ? (
        <>
          <path d="M10 6h11M10 12h11M10 18h11M3 3h1v6M3 9h3M3 14a2 2 0 1 1 3 2l-3 4h4" />
        </>
      ) : name === "align" ? (
        <path d="M3 5h18M3 10h12M3 15h18M3 20h12" />
      ) : name === "folder" ? (
        <path d="M3 7V5h6l2 2h10v13H3Z" />
      ) : name === "expense" ? (
        <>
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M9 7h6M9 12h6M9 16h3" />
        </>
      ) : name === "settings" ? (
        <>
          <path d="m9 3-.6 2.1-1.8 1L4.5 6l-2 3.5 1.5 1.6v1.8L2.5 14.5l2 3.5 2.1-.1 1.8 1L9 21h4l.6-2.1 1.8-1 2.1.1 2-3.5-1.5-1.6v-1.8l1.5-1.6-2-3.5-2.1.1-1.8-1L13 3Z" />
          <circle cx="11" cy="12" r="3" />
        </>
      ) : name === "logout" ? (
        <>
          <path d="M10 17v3H4V4h6v3M9 12h12m-4-4 4 4-4 4" />
        </>
      ) : (
        <>
          <path d="M21 3v6h-6M3 21v-6h6" />
          <path d="M5.5 7a7.5 7.5 0 0 1 12.4-1.5L21 9M3 15l3.1 3.5A7.5 7.5 0 0 0 18.5 17" />
        </>
      )}
    </svg>
  );
}
