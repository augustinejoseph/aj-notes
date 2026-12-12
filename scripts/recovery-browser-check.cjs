require("./browser-typescript.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mutationSchema, applyMutation } = require("../lib/model.ts");
const origin = process.env.NOTES_PREVIEW_URL || "http://localhost:3003";
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const data = new Map(),
      changes = [],
      receipts = new Map();
    await context.route("**/api/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.pathname === "/api/identity")
        return route.fulfill({
          json: { owner: "recovery-test-owner", email: "test@example.test" },
        });
      if (url.pathname === "/api/sync" && request.method() === "GET") {
        const cursor = Number(url.searchParams.get("cursor") || 0);
        return route.fulfill({
          json: {
            changes: changes.filter((r) => r.seq > cursor),
            cursor: changes.length,
            more: false,
          },
        });
      }
      if (url.pathname === "/api/sync") {
        const mutation = mutationSchema.parse(request.postDataJSON());
        if (receipts.has(mutation.id))
          return route.fulfill({ json: receipts.get(mutation.id) });
        const result = applyMutation(
          data.get(mutation.entityId),
          mutation,
          randomUUID,
        );
        data.set(result.row.id, result.row);
        changes.push({ seq: changes.length + 1, payload: result.row });
        const response = { rows: [result.row], conflict: result.conflict };
        receipts.set(mutation.id, response);
        return route.fulfill({ json: response });
      }
      return route.fulfill({
        status: 404,
        json: { error: "Test fixture unavailable" },
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const sync = async () => {
      await Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/sync" &&
            response.request().method() === "GET",
        ),
        page.evaluate(() => window.dispatchEvent(new Event("online"))),
      ]);
    };
    await page.goto(origin);
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Note title", exact: true })
      .fill("Recovery acceptance note");
    const editor = page.locator('.bn-editor[contenteditable="true"]');
    await editor.fill("Text to recover");
    await page.waitForTimeout(300);
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "note_versions").length,
      0,
      "Typing and sync must not create versions",
    );
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "note_versions").length,
      1,
      "Leaving a changed note creates one version",
    );
    await page
      .locator(".note-item")
      .filter({ hasText: "Recovery acceptance note" })
      .click();
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "note_versions").length,
      1,
      "Leaving an unchanged note must not duplicate its version",
    );
    await page
      .locator(".note-item")
      .filter({ hasText: "Recovery acceptance note" })
      .click();
    await editor.fill("Kept text");
    await page.waitForTimeout(300);
    const actions = () =>
      page.getByRole("button", { name: "Note actions", exact: true }).click();
    await actions();
    await page.getByRole("button", { name: "Lock note", exact: true }).click();
    await page.reload();
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "note_versions").length,
      2,
      "Reload completes one pending checkpoint",
    );
    await actions();
    assert.equal(
      await page
        .getByRole("button", { name: "Delete note", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await page.getByRole("tab", { name: "Summary", exact: true }).count(),
      0,
    );
    await page
      .getByRole("button", { name: "View summary", exact: true })
      .click();
    await page.getByText("No summary", { exact: true }).waitFor();
    await actions();
    await page
      .getByRole("button", { name: "View original", exact: true })
      .click();
    await editor.fill("Edited while locked");
    await sync();
    await actions();
    await page
      .getByRole("button", { name: "Edit history", exact: true })
      .click();
    const historyDialog = page.getByRole("dialog", {
      name: "Edit history",
      exact: true,
    });
    const storedVersion = [...data.values()].find(
      (r) =>
        r.kind === "note_versions" &&
        JSON.stringify(r.data.document).includes("Text to recover"),
    );
    assert.ok(storedVersion);
    const version = historyDialog.locator(
      `details[data-version-id="${storedVersion.id}"]`,
    );
    await version.locator("summary").click();
    await version
      .getByRole("button", { name: "Restore this version", exact: true })
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector('.bn-editor[contenteditable="true"]')
        ?.textContent.includes("Text to recover"),
    );
    await context.setOffline(true);
    await actions();
    await page
      .getByRole("button", { name: "Unlock note", exact: true })
      .click();
    await actions();
    await page
      .getByRole("button", { name: "Delete note", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Delete note?", exact: true })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await context.setOffline(false);
    await sync();
    assert.ok(
      [...data.values()].some(
        (r) =>
          r.kind === "notes" &&
          r.deleted &&
          r.data.title === "Recovery acceptance note",
      ),
    );
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const trash = page.getByRole("dialog", { name: "Trash", exact: true });
    await trash
      .getByText("Recovery acceptance note", { exact: true })
      .waitFor();
    await trash.getByRole("button", { name: "Restore", exact: true }).click();
    await page.waitForFunction(() =>
      document
        .querySelector('.bn-editor[contenteditable="true"]')
        ?.textContent.includes("Text to recover"),
    );
    await page.reload();
    await page.waitForFunction(() =>
      document
        .querySelector('.bn-editor[contenteditable="true"]')
        ?.textContent.includes("Text to recover"),
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await actions();
    const deleteButton = page.getByRole("button", {
      name: "Delete note",
      exact: true,
    });
    const bounds = await deleteButton.boundingBox();
    assert.ok(
      bounds &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= 1440 &&
        bounds.y + bounds.height <= 1000,
    );
    assert.equal(await deleteButton.isEnabled(), true);
    assert.deepEqual(errors, []);
    console.log(
      "Passed: lock persists, locked editing, summary menu, history restores removed text, Trash restore survives reload",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
