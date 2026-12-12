/* Browser-only API fixtures; no authentication bypass in production code. */
require("./browser-typescript.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mutationSchema } = require("../lib/model.ts");
const { expenseStates, appendEvent } = require("../lib/expenses.ts");
const origin = process.env.NOTES_PREVIEW_URL || "http://localhost:3003";
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const data = new Map(),
      changes = [],
      receipts = new Map();
    let loseNextResponse = false;
    await context.route("**/api/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.pathname === "/api/identity")
        return route.fulfill({
          json: { owner: "expense-browser-owner", email: "owner@example.test" },
        });
      if (url.pathname === "/api/sync" && request.method() === "GET") {
        const cursor = Number(url.searchParams.get("cursor") || 0),
          selected = changes.filter((c) => c.seq > cursor);
        return route.fulfill({
          json: {
            changes: selected,
            cursor: selected.at(-1)?.seq || cursor,
            more: false,
          },
        });
      }
      if (url.pathname === "/api/sync" && request.method() === "POST") {
        const m = mutationSchema.parse(request.postDataJSON());
        let result = receipts.get(m.id);
        if (!result) {
          try {
            assert(!data.has(m.entityId), "Financial history is immutable");
            if (m.kind === "expense_events") {
              const state = expenseStates([...data.values()]).find(
                (s) => s.id === m.data.entryId,
              );
              assert(state, "Expense unavailable");
              appendEvent(state, m.entityId, m.data);
            }
            const row = {
              id: m.entityId,
              kind: m.kind,
              revision: 1,
              deleted: false,
              data: m.data,
            };
            data.set(row.id, row);
            changes.push({ seq: changes.length + 1, payload: row });
            result = { rows: [row], conflict: false };
          } catch (error) {
            result = { rows: [], conflict: false, rejected: error.message };
          }
          receipts.set(m.id, result);
        }
        if (loseNextResponse) {
          loseNextResponse = false;
          return route.abort("failed");
        }
        return route.fulfill({ json: result });
      }
      return route.fulfill({
        status: 404,
        json: { error: "Unknown fixture endpoint" },
      });
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(origin);
    const menu = page.getByRole("button", { name: "Open menu", exact: true });
    await menu.click();
    assert(await page.getByRole("dialog").isVisible());
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Open menu",
    );
    await menu.click();
    await page.mouse.click(500, 400);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await menu.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Expenses", exact: true })
      .click();
    await page.waitForURL("**/expenses");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const popup = page.getByRole("dialog");
    async function save() {
      await popup.getByRole("button", { name: "Save", exact: true }).click();
      await page.locator(".expense-form").waitFor({ state: "detached" });
    }
    async function sync() {
      console.log("Syncing expenses");
      await page.getByRole("button", { name: "Sync", exact: true }).click();
      await page
        .getByRole("status")
        .filter({
          hasText:
            /All notes, expenses, loans and images available offline|changes need review/,
        })
        .waitFor();
    }
    async function closeDetail() {
      await popup
        .getByRole("button", { name: "Close dialog", exact: true })
        .click();
    }
    async function open(reason = "Dinner") {
      console.log("Opening expense:", reason);
      await page.locator(".expense-row").filter({ hasText: reason }).click();
    }
    async function repay(amount, label = "Receive repayment") {
      await popup.getByRole("button", { name: label, exact: true }).click();
      await popup.getByLabel("Amount (INR)", { exact: true }).fill(amount);
      await save();
    }
    await page.getByRole("button", { name: "Add expense" }).click();
    await popup.getByRole("button", { name: "Add new person" }).click();
    await popup.getByLabel("Person name", { exact: true }).fill("Alex");
    await popup.getByLabel("Amount (INR)", { exact: true }).fill("1000");
    await popup.getByLabel("Reason", { exact: true }).fill("Dinner");
    await popup
      .getByLabel("Due date (optional)", { exact: true })
      .fill("2026-01-01");
    assert.equal(
      await popup.getByLabel("Transaction date", { exact: true }).inputValue(),
      await page.evaluate(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      }),
    );
    await save();
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "people").length,
      1,
    );
    await open();
    await page.waitForURL(/\/expenses\/[^/]+$/);
    const expenseUrl = page.url();
    await page.reload();
    await page.locator(".expense-detail").waitFor();
    assert.equal(page.url(), expenseUrl);
    await repay("250");
    await popup
      .locator(".repayment-progress")
      .filter({ hasText: "25%" })
      .waitFor();
    assert(
      (await popup.locator(".entry-amounts").innerText()).includes("750.00"),
    );
    await closeDetail();
    await sync();
    const entry = [...data.values()].find((r) => r.kind === "expenses");
    const firstRepay = expenseStates([...data.values()])[0].lastId;
    await context.setOffline(true);
    await open();
    await repay("750");
    await popup
      .getByRole("button", { name: "Close entry", exact: true })
      .click();
    await popup
      .getByRole("button", { name: "Close entry", exact: true })
      .waitFor({ state: "detached" });
    await closeDetail();
    await page.reload();
    await page.getByRole("region", { name: "Expenses", exact: true }).waitFor();
    await page.getByRole("checkbox", { name: "History", exact: true }).check();
    await open();
    await popup
      .getByRole("button", { name: "Void this repayment", exact: true })
      .first()
      .click();
    await popup
      .getByLabel("Reason for correction", { exact: true })
      .fill("Wrong payment");
    await save();
    await popup
      .getByText(
        "Reopened because this correction restored an outstanding balance.",
      )
      .waitFor();
    await closeDetail();
    await context.setOffline(false);
    await sync();
    let state = expenseStates([...data.values()])[0];
    assert.equal(state.remaining, 25000);
    assert.equal(
      state.repayments.find((r) => r.id === firstRepay).voided,
      true,
    );
    await page
      .getByRole("checkbox", { name: "History", exact: true })
      .uncheck();
    await open();
    await popup
      .getByRole("button", { name: "Edit details", exact: true })
      .click();
    await popup.getByLabel("Amount (INR)", { exact: true }).fill("1200");
    await popup
      .getByLabel("Reason for correction", { exact: true })
      .fill("Taxi included");
    await save();
    const amounts = await popup.locator(".entry-amounts").innerText();
    assert(amounts.includes("Original amount") && amounts.includes("1,000.00"));
    assert(
      amounts.includes("Corrected amount") && amounts.includes("1,200.00"),
    );
    await closeDetail();
    await sync();
    assert.equal(expenseStates([...data.values()])[0].remaining, 45000);
    // Simulate a remote change while this device records a stale offline repayment.
    await context.setOffline(true);
    const remoteId = randomUUID(),
      remoteState = expenseStates([...data.values()])[0];
    const remote = {
      id: remoteId,
      kind: "expense_events",
      revision: 1,
      deleted: false,
      data: {
        entryId: entry.id,
        previousId: remoteState.lastId,
        createdAt: new Date().toISOString(),
        action: { type: "repayment", amount: 10000, date: "2026-12-11" },
      },
    };
    data.set(remote.id, remote);
    changes.push({ seq: changes.length + 1, payload: remote });
    await open();
    await repay("50");
    await closeDetail();
    await context.setOffline(false);
    await sync();
    await page
      .getByRole("heading", { name: "Changes needing review" })
      .waitFor();
    assert.equal(expenseStates([...data.values()])[0].remaining, 35000);
    assert(
      (
        await page.locator(".money-card.receivable strong").innerText()
      ).includes("350.00"),
    );
    await page
      .getByRole("button", { name: "Dismiss notice", exact: true })
      .click();
    // Lose an acknowledged response; retry must not duplicate a repayment.
    await open();
    await repay("50");
    await closeDetail();
    loseNextResponse = true;
    await page.getByRole("button", { name: "Sync", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "Sync needs attention" })
      .waitFor();
    await sync();
    assert.equal(expenseStates([...data.values()])[0].remaining, 30000);
    await page.getByRole("button", { name: "Add expense" }).click();
    await popup.getByRole("combobox", { name: "Person", exact: true }).click();
    await popup.getByRole("option", { name: "Alex", exact: true }).click();
    await popup
      .getByRole("combobox", { name: "Direction", exact: true })
      .click();
    await popup
      .getByRole("option", {
        name: "You owe · money I borrowed or received",
        exact: true,
      })
      .click();
    await popup.getByLabel("Amount (INR)", { exact: true }).fill("200");
    await popup
      .getByLabel("Reason", { exact: true })
      .fill("Borrowed for lunch");
    await save();
    await sync();
    assert.equal(
      [...data.values()].filter((r) => r.kind === "people").length,
      1,
    );
    assert(
      (await page.locator(".money-card.payable strong").innerText()).includes(
        "200.00",
      ),
    );
    await open("Borrowed for lunch");
    await repay("100", "Pay back");
    await popup.getByText("Paid back:", { exact: false }).waitFor();
    await closeDetail();
    await sync();
    // Verify validation failures do not leak an aborted IndexedDB transaction error.
    await open();
    await popup
      .getByRole("button", { name: "Receive repayment", exact: true })
      .click();
    await popup.getByLabel("Amount (INR)", { exact: true }).fill("9999");
    await popup.getByRole("button", { name: "Save", exact: true }).click();
    await popup.getByRole("alert").waitFor();
    await popup.getByRole("button", { name: "Cancel", exact: true }).click();
    await closeDetail();
    await page.screenshot({
      path: "/tmp/aj-expenses-desktop.png",
      fullPage: true,
    });
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        `Expenses overflow at ${width}px`,
      );
      await menu.click();
      await page.keyboard.press("Tab");
      assert(await popup.evaluate((el) => el.contains(document.activeElement)));
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "Open menu",
      );
      await page.screenshot({
        path: `/tmp/aj-expenses-${width}.png`,
        fullPage: true,
      });
    }
    await menu.click();
    await popup.getByRole("button", { name: "Notes", exact: true }).click();
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Note title", exact: true })
      .fill("Mobile note");
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    await page.locator(".note-item").filter({ hasText: "Mobile note" }).click();
    await page
      .getByRole("textbox", { name: "Note title", exact: true })
      .waitFor();
    await page.screenshot({
      path: "/tmp/aj-notes-tidy-mobile.png",
      fullPage: true,
    });
    await page.locator(".editor-toolbar").waitFor();
    assert.equal(await page.locator(".notes-panel").isVisible(), false);
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    await menu.click();
    await popup
      .getByRole("button", { name: "New folder", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByLabel("Folder name", { exact: true })
      .fill("Projects");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await page.getByRole("group", { name: "Folders", exact: true }).waitFor();
    await page.locator(".folder-name").filter({ hasText: "Projects" }).click();
    await page.waitForURL(origin + "/notes");
    assert.equal(await page.locator(".note-row").count(), 0);
    await page
      .getByRole("combobox", { name: "Filter by folder", exact: true })
      .click();
    await page
      .getByRole("option", { name: "All folders", exact: true })
      .click();
    await page
      .locator(".note-item")
      .filter({ hasText: "Mobile note" })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Expense browser checks passed: creation, people, summaries, repayments, corrections, closure, offline reopening, conflict review, retry, drawer focus, responsive layouts and mobile Notes navigation.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
