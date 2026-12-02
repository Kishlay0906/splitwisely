import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
test("dashboard, natural-language preview and receipt inbox on desktop and mobile", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    const page = await browser.newPage(),
      base = process.env.TEST_WEB_URL || "http://localhost:3000";
    await page.goto(base);
    await page
      .getByRole("button", { name: "Add expense", exact: true })
      .click();
    await page.getByRole("button", { name: "Smart entry" }).click();
    await page
      .getByLabel("Describe the expense")
      .fill("Rohan paid ₹1,200 for lunch, split equally with everyone.");
    await page.getByRole("button", { name: "Create draft" }).click();
    await page.getByRole("button", { name: "Preview split" }).click();
    await page.getByText("Split preview", { exact: true }).waitFor();
    assert.ok(
      await page.getByRole("button", { name: "Confirm expense" }).isEnabled(),
    );
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: /Receipt inbox/i })
      .first()
      .click();
    await page.getByText("Anjuna dinner", { exact: true }).first().waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  } finally {
    await browser.close();
  }
});
