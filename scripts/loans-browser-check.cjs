/* Browser-only fixtures; production authentication remains unchanged. */
require("./browser-typescript.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { mutationSchema, applyMutation } = require("../lib/model.ts");
const { isLoanKind, validateLoanRecord } = require("../lib/loans.ts");
const { today } = require("../lib/expenses.ts");
const origin = process.env.NOTES_PREVIEW_URL || "http://localhost:3003";
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      hasTouch: true,
    });
    const records = new Map(),
      changes = [],
      receipts = new Map();
    await context.route("**/api/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.pathname === "/api/identity")
        return route.fulfill({
          json: { owner: "loan-browser-owner", email: "owner@example.test" },
        });
      if (url.pathname === "/api/sync" && request.method() === "GET") {
        const selected = changes.filter(
          (c) => c.seq > Number(url.searchParams.get("cursor") || 0),
        );
        return route.fulfill({
          json: {
            changes: selected,
            cursor:
              selected.at(-1)?.seq ||
              Number(url.searchParams.get("cursor") || 0),
            more: false,
          },
        });
      }
      if (url.pathname === "/api/sync" && request.method() === "POST") {
        const m = mutationSchema.parse(request.postDataJSON());
        let result = receipts.get(m.id);
        if (!result) {
          try {
            if (isLoanKind(m.kind)) {
              assert(!records.has(m.entityId));
              validateLoanRecord(m.kind, m.entityId, m.data, [
                ...records.values(),
              ]);
            }
            const { row } = applyMutation(
              records.get(m.entityId),
              m,
              require("node:crypto").randomUUID,
            );
            records.set(row.id, row);
            changes.push({ seq: changes.length + 1, payload: row });
            result = { rows: [row], conflict: false };
          } catch (error) {
            result = { rows: [], conflict: false, rejected: error.message };
          }
          receipts.set(m.id, result);
        }
        return route.fulfill({ json: result });
      }
      return route.fulfill({ status: 404, json: { error: "Unknown fixture" } });
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(origin);
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Note title", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    assert.equal(
      await page.locator(".note-row").count(),
      0,
      "Opening an empty note must not save it",
    );
    await page.getByRole("button", { name: "Sync", exact: true }).click();
    assert.equal(
      [...records.values()].filter((r) => r.kind === "notes").length,
      0,
    );
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Note title", exact: true })
      .fill("Title only");
    await page
      .getByRole("button", { name: "Back to notes", exact: true })
      .click();
    await page.getByText("Title only", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Sync", exact: true }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Sync"]')
          .getAttribute("aria-busy") === "false",
    );
    assert.equal(
      [...records.values()].filter((r) => r.kind === "notes").length,
      1,
    );
    // The first dropdown option is the colored add action.
    await page.getByRole("combobox", { name: "Filter by folder" }).click();
    const options = page.getByRole("option");
    assert.match(await options.first().innerText(), /Add folder/);
    await options.first().click();
    const folderDialog = page.getByRole("dialog", { name: "New folder" });
    await folderDialog
      .getByLabel("Folder name", { exact: true })
      .fill("Projects");
    await folderDialog
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await folderDialog.waitFor({ state: "hidden" });
    assert.equal(
      await page
        .getByRole("combobox", { name: "Filter by folder" })
        .inputValue(),
      "Projects",
    );
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "AJ Notes" });
    const nav = await drawer.locator("nav > button").allTextContents();
    assert.deepEqual(
      nav.slice(0, 3).map((s) => s.trim()),
      ["Notes", "Expenses", "Loans"],
    );
    assert.equal(await drawer.locator(".folder-notes").count(), 0);
    await drawer.getByRole("button", { name: "Loans", exact: true }).click();
    await page.waitForURL(/\/loans$/);
    async function addPerson(name) {
      await page
        .getByRole("button", { name: "Add person", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: "Add loan person" });
      await dialog.getByLabel("Name", { exact: true }).fill(name);
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    }
    await page.locator(".loan-people summary").click();
    await addPerson("Alice");
    await addPerson("Bob");
    await page.getByRole("button", { name: "Add loan", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add loan", exact: true });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await dialog.screenshot({ path: `/tmp/aj-notes-add-loan-${width}.png` });
      assert(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        `Loan popup overflow at ${width}`,
      );
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await dialog.getByLabel("Loan name", { exact: true }).fill("Shared home");
    await dialog.getByLabel("Loan type", { exact: true }).fill("Home");
    await dialog.getByLabel("Lender", { exact: true }).fill("Example bank");
    await dialog
      .getByRole("combobox", { name: "Borrowers", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Combined / shared", exact: true })
      .click();
    await dialog
      .getByRole("combobox", { name: "Interest type", exact: true })
      .click();
    await page.getByRole("option", { name: "Floating", exact: true }).click();
    await dialog
      .getByLabel("Loan principal (₹)", { exact: true })
      .fill("100000");
    await dialog
      .getByLabel("Annual loan interest rate (%)", { exact: true })
      .fill("12");
    await dialog.getByLabel("Tenure (months)", { exact: true }).fill("12");
    await dialog
      .getByLabel("First EMI month", { exact: true })
      .fill(today().slice(0, 7));
    await dialog
      .getByRole("combobox", { name: "EMI mode", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Enter lender’s EMI", exact: true })
      .click();
    await dialog.getByLabel("Monthly EMI (₹)", { exact: true }).fill("10000");
    await dialog.getByLabel("Alice", { exact: true }).check();
    await dialog.getByLabel("Bob", { exact: true }).check();
    await dialog.getByLabel("Share (%)", { exact: true }).nth(0).fill("60");
    await dialog.getByLabel("Share (%)", { exact: true }).nth(1).fill("40");
    await dialog
      .getByRole("button", { name: "Save loan", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("heading", { name: "Shared home", exact: true })
      .waitFor();
    await page.waitForURL(/\/loans\/[^/]+$/);
    assert.equal(
      await page
        .getByRole("heading", { name: "Shared home", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page.getByRole("img", { name: /^Principal balance from/ }).count(),
      1,
    );
    const loanUrl = page.url();
    await page.reload();
    await page
      .getByRole("heading", { name: "Shared home", exact: true })
      .waitFor();
    assert.equal(page.url(), loanUrl);
    await page.getByRole("button", { name: "Back to loans" }).click();
    await page.waitForURL(/\/loans$/);
    await page.screenshot({
      path: "/tmp/aj-notes-loan-list.png",
      fullPage: true,
    });
    await page.goBack();
    await page
      .getByRole("heading", { name: "Shared home", exact: true })
      .waitFor();
    await page.goForward();
    await page.waitForURL(/\/loans$/);
    await page.getByRole("button", { name: /Shared home/ }).click();

    async function payment(type, person, amount) {
      await page
        .getByRole("button", { name: "Loan actions", exact: true })
        .click();
      await page
        .getByRole("menuitem", {
          name: type === "payment" ? "EMI payment" : "Principal prepayment",
          exact: true,
        })
        .click();
      const modal = page.getByRole("dialog", {
        name: type === "payment" ? "EMI payment" : "Principal prepayment",
        exact: true,
      });
      await modal
        .getByRole("combobox", { name: "Who paid", exact: true })
        .click();
      await page.getByRole("option", { name: person, exact: true }).click();
      await modal.getByLabel("Amount paid (₹)", { exact: true }).fill(amount);
      await modal.getByRole("button", { name: "Save", exact: true }).click();
      await modal.waitFor({ state: "hidden" });
    }
    await payment("payment", "Alice", "6000");
    await payment("payment", "Bob", "4000");
    await payment("prepayment", "Bob", "10000");
    assert.match(await page.locator(".loan-totals").innerText(), /81,000/);
    assert.match(await page.locator(".loan-totals").innerText(), /1,000/);
    await page.getByRole("button", { name: "Loan actions" }).click();
    await page
      .getByRole("menuitem", { name: "Rate / repo adjustment", exact: true })
      .click();
    const rateDialog = page.getByRole("dialog", {
      name: "Rate / repo adjustment",
      exact: true,
    });
    await rateDialog
      .getByLabel("New applied annual loan rate (%)", { exact: true })
      .fill("6");
    await rateDialog.getByRole("button", { name: "Save", exact: true }).click();
    await rateDialog.waitFor({ state: "hidden" });
    assert.match(await page.locator(".loan-totals").innerText(), /80,500/);
    await page.getByRole("button", { name: "Loan actions" }).click();
    await page
      .getByRole("menuitem", { name: "Loan settings", exact: true })
      .click();
    const settingsDialog = page.getByRole("dialog", {
      name: "Loan settings",
      exact: true,
    });
    await settingsDialog
      .getByRole("combobox", {
        name: "After principal prepayments",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: "Reduce EMI, keep remaining tenure",
        exact: true,
      })
      .click();
    await settingsDialog
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await settingsDialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".workspace-switch").count(), 0);
    assert.equal(
      await page
        .getByRole("button", { name: "Open menu", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Add loan", exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "Back to loans" }).click();
    await page.getByRole("button", { name: "Sync", exact: true }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Sync"]')
          .getAttribute("aria-busy") === "false",
    );
    assert.equal(
      [...records.values()].filter((r) => r.kind === "loan_events").length,
      5,
    );
    await page.reload();
    await page.getByRole("button", { name: /Shared home/ }).click();
    assert.match(await page.locator(".loan-totals").innerText(), /80,500/);
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `Page overflow at ${width}`,
      );
      await page.screenshot({
        path: `/tmp/aj-notes-loans-${width}.png`,
        fullPage: true,
      });
    }
    if (!process.env.SKIP_OFFLINE_CHECK) {
      await context.setOffline(true);
      await page.reload();
      await page
        .getByRole("heading", { name: "Shared home", exact: true })
        .waitFor();
      assert.match(await page.locator(".loan-totals").innerText(), /80,500/);
      await context.setOffline(false);
    }

    await page.getByRole("button", { name: "Loan actions" }).click();
    await page
      .getByRole("menuitem", { name: "Close loan", exact: true })
      .click();
    const closeDialog = page.getByRole("dialog", {
      name: "Close loan",
      exact: true,
    });
    await closeDialog
      .getByRole("button", { name: "Close loan", exact: true })
      .click();
    await closeDialog.waitFor({ state: "hidden" });
    await page.getByRole("status").filter({ hasText: "Closed ·" }).waitFor();
    assert.equal(await page.locator(".chart-forecast").count(), 0);
    await page.reload();
    await page.getByRole("status").filter({ hasText: "Closed ·" }).waitFor();
    await page.getByRole("button", { name: "Loan actions" }).click();
    await page
      .getByRole("menuitem", { name: "Reopen loan", exact: true })
      .click();
    await page.locator(".chart-forecast").waitFor();
    await page.getByRole("button", { name: "Back to loans" }).click();
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await page.waitForURL(/\/expenses$/);
    await page.locator('section[aria-label="Expenses"]').waitFor();
    assert(
      !(await page.getByText("Alice", { exact: true }).count()),
      "Loan people must not appear in Expenses",
    );
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await page.waitForURL(origin + "/notes");
    // Touch gestures away from form controls switch home sections.
    async function swipe(selector, startX, endX) {
      await page.locator(selector).evaluate(
        (element, { startX, endX }) => {
          const start = new Touch({
            identifier: 1,
            target: element,
            clientX: startX,
            clientY: 200,
          });
          element.dispatchEvent(
            new TouchEvent("touchstart", {
              bubbles: true,
              touches: [start],
              changedTouches: [start],
            }),
          );
          const end = new Touch({
            identifier: 1,
            target: element,
            clientX: endX,
            clientY: 210,
          });
          element.dispatchEvent(
            new TouchEvent("touchend", {
              bubbles: true,
              touches: [],
              changedTouches: [end],
            }),
          );
        },
        { startX, endX },
      );
    }
    await swipe(".notes-panel", 300, 100);
    await page.waitForURL(/\/expenses$/);
    await swipe(".expenses", 100, 300);
    await page.waitForURL(origin + "/notes");
    assert.deepEqual(errors, []);
    console.log(
      "Loan browser checks passed: notes, menus, people, popup layout, shares, payments, charts, closure/reopen, settings, direct routes, back/forward, sync/reload, responsive layout and touch swipes.",
    );
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
