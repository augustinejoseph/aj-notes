import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../scripts/load-config.mjs";

afterEach(() => vi.unstubAllEnvs());

describe("APP_CONFIG precedence", () => {
  it("preserves an explicitly configured allowed email", () => {
    vi.stubEnv(
      "APP_CONFIG",
      JSON.stringify({ ALLOWED_EMAIL: "old@example.com" }),
    );
    vi.stubEnv("ALLOWED_EMAIL", "current@example.com");
    loadConfig();
    expect(process.env.ALLOWED_EMAIL).toBe("current@example.com");
  });

  it("loads the allowed email when no explicit setting exists", () => {
    vi.stubEnv(
      "APP_CONFIG",
      JSON.stringify({ ALLOWED_EMAIL: "owner@example.com" }),
    );
    vi.stubEnv("ALLOWED_EMAIL", undefined);
    loadConfig();
    expect(process.env.ALLOWED_EMAIL).toBe("owner@example.com");
  });
});
