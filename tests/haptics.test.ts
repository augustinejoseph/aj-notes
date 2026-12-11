import { afterEach, expect, it, vi } from "vitest";
import { hapticFeedback } from "../lib/haptics";
afterEach(() => vi.unstubAllGlobals());
it("gives brief feedback on supported devices and respects reduced motion", () => {
  const vibrate = vi.fn();
  vi.stubGlobal("navigator", { vibrate });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  hapticFeedback();
  expect(vibrate).toHaveBeenCalledWith(8);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  hapticFeedback();
  expect(vibrate).toHaveBeenCalledTimes(1);
});
it("leaves actions working when vibration is unavailable or blocked", () => {
  vi.stubGlobal("navigator", {});
  expect(hapticFeedback).not.toThrow();
  vi.stubGlobal("navigator", {
    vibrate: () => {
      throw new Error("Blocked");
    },
  });
  expect(hapticFeedback).not.toThrow();
});
