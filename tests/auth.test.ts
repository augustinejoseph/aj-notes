import { afterEach, describe, expect, it, vi } from "vitest";

const { save, nextAuth } = vi.hoisted(() => ({
  save: vi.fn().mockResolvedValue(undefined),
  nextAuth: vi.fn((_config: unknown) => ({})),
}));
vi.mock("../scripts/load-config.mjs", () => ({}));
vi.mock("next-auth", () => ({ default: nextAuth }));
vi.mock("../lib/db", () => ({
  db: () => ({
    insert: () => ({ values: () => ({ onConflictDoUpdate: save }) }),
  }),
}));
import "../auth";

const config = nextAuth.mock.calls[0]![0] as unknown as {
  callbacks: {
    signIn: (input: {
      user: { email?: string };
      profile?: { email_verified?: boolean };
    }) => Promise<boolean>;
  };
};
afterEach(() => {
  vi.unstubAllEnvs();
  save.mockClear();
});

describe("Google owner access", () => {
  it("accepts a verified owner with case and surrounding whitespace differences", async () => {
    vi.stubEnv("ALLOWED_EMAIL", " Owner@Example.com ");
    expect(
      await config.callbacks.signIn({
        user: { email: "owner@example.com" },
        profile: { email_verified: true },
      }),
    ).toBe(true);
    expect(save).toHaveBeenCalledOnce();
  });

  it.each([
    { user: { email: "other@example.com" }, profile: { email_verified: true } },
    {
      user: { email: "owner@example.com" },
      profile: { email_verified: false },
    },
    { user: { email: "owner@example.com" } },
    { user: {}, profile: { email_verified: true } },
  ])(
    "denies unmatched or unverified accounts before database access",
    async (input) => {
      vi.stubEnv("ALLOWED_EMAIL", "owner@example.com");
      expect(await config.callbacks.signIn(input)).toBe(false);
      expect(save).not.toHaveBeenCalled();
    },
  );
});
