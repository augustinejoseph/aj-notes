import { expect, it } from "vitest";
import { swipeSection } from "../lib/workspace-swipe";

it("switches sections only for a deliberate horizontal swipe toward the other section", () => {
  const start = { x: 100, y: 100 };
  expect(swipeSection(start, { x: 20, y: 110 }, false)).toBe("/expenses");
  expect(swipeSection(start, { x: 180, y: 110 }, true)).toBe("/notes");
  expect(swipeSection(start, { x: 180, y: 110 }, false)).toBeNull();
  expect(swipeSection(start, { x: 20, y: 110 }, true)).toBeNull();
  expect(swipeSection(start, { x: 80, y: 100 }, false)).toBeNull();
  expect(swipeSection(start, { x: 20, y: 180 }, false)).toBeNull();
});
