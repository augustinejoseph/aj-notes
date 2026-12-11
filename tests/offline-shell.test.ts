import { afterEach, expect, it, vi } from "vitest";
import { prepareOfflineShell } from "../lib/offline-shell";
afterEach(() => vi.unstubAllGlobals());
it("caches the production editor and shell", async () => {
  const put = vi.fn();
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({}),
      ready: Promise.resolve(),
    },
  });
  vi.stubGlobal("caches", {
    open: async () => ({ match: async () => undefined, put }),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/offline-assets.json"
        ? Response.json({ assets: ["/_next/static/editor.js"] })
        : new Response("asset"),
    ),
  );
  await prepareOfflineShell();
  expect(put.mock.calls.map((call) => call[0])).toEqual([
    "/_next/static/editor.js",
    "/",
    "/offline-assets.json",
  ]);
});
it("reports an unavailable asset without calling it an authentication error", async () => {
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({}),
      ready: Promise.resolve(),
    },
  });
  vi.stubGlobal("location", { origin: "https://notes.example" });
  vi.stubGlobal("caches", {
    open: async () => ({ match: async () => undefined, put: vi.fn() }),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/offline-assets.json"
        ? Response.json({ assets: ["/_next/static/old.js"] })
        : new Response("missing", { status: 404 }),
    ),
  );
  await expect(prepareOfflineShell()).rejects.toThrow(
    "Offline asset unavailable (404): /_next/static/old.js",
  );
});
