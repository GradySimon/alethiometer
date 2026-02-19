import { mkdirSync } from "node:fs";
import path from "node:path";

import { chromium, type Locator } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://localhost:3001";
const outputDir = path.join(process.cwd(), "output", "playwright");

mkdirSync(outputDir, { recursive: true });

async function expectVisible(locator: Locator, timeout = 15_000) {
  await locator.waitFor({ state: "visible", timeout });
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1560, height: 980 } });
  const runId = Date.now();

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });

    await expectVisible(page.getByRole("heading", { name: "Alethiometer" }));
    const loadingMap = page.getByText("Loading map...");
    if (await loadingMap.isVisible().catch(() => false)) {
      await loadingMap.waitFor({ state: "hidden", timeout: 20_000 });
    }

    await page.getByRole("button", { name: "New question" }).click();

    const firstQuestion = `Will inflation cool below 3% by Q4 2026? (${runId})`;
    await page
      .getByPlaceholder("Will inflation cool below 3% this year?")
      .fill(firstQuestion);
    await page
      .getByPlaceholder("Frame the random variable, relevant timeframe, and context.")
      .fill(
        "Question tracks year-over-year CPI in December 2026 relative to the prior year."
      );
    await page.getByRole("button", { name: "Create question" }).click();

    await expectVisible(page.locator("h2", { hasText: firstQuestion }));

    await page.getByRole("button", { name: "New assessment" }).click();
    await expectVisible(page.getByRole("button", { name: "Save assessment" }));

    const slider = page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Save assessment" }) })
      .locator('input[type="range"]');
    await slider.fill("67");
    await expectVisible(page.getByText("Belief: 67%"));

    await page.getByRole("button", { name: "Save assessment" }).click();
    await expectVisible(page.getByText("67%").first());

    await page
      .getByPlaceholder("Describe what this evidence says and why it matters.")
      .fill("Energy futures and wage trend data both suggest a continued decline.");
    await page.getByRole("button", { name: "Add evidence" }).click();

    await expectVisible(
      page.getByText("Energy futures and wage trend data both suggest a continued decline.")
    );

    const secondQuestion = `Will real GDP growth exceed 2% in 2026? (${runId})`;
    await page.getByRole("button", { name: "New question" }).click();
    await page
      .getByPlaceholder("Will inflation cool below 3% this year?")
      .fill(secondQuestion);
    await page
      .getByPlaceholder("Frame the random variable, relevant timeframe, and context.")
      .fill(
        "Uses quarterly GDP releases and year-end revisions to determine annual real growth."
      );
    await page.getByRole("button", { name: "Create question" }).click();

    await expectVisible(page.locator("h2", { hasText: secondQuestion }));

    await page.locator("select").first().selectOption("question");
    await page.locator("select").nth(1).selectOption({ label: firstQuestion });
    await page
      .getByPlaceholder("Describe what this evidence says and why it matters.")
      .fill("Inflation easing could increase real income and support growth.");
    await page.getByRole("button", { name: "Add evidence" }).click();

    await expectVisible(
      page.getByText("Inflation easing could increase real income and support growth.")
    );

    await page.screenshot({
      path: path.join(outputDir, "smoke-flow.png"),
      fullPage: true
    });

    await page.getByRole("button", { name: "Close" }).first().click();

    await page.screenshot({
      path: path.join(outputDir, "graph-after-smoke.png"),
      fullPage: true
    });

    console.log("Smoke flow completed successfully.");
    console.log(`Screenshots saved to ${outputDir}`);
  } catch (error) {
    await page.screenshot({
      path: path.join(outputDir, "smoke-failure.png"),
      fullPage: true
    });
    throw error;
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error("Smoke flow failed:", error);
  process.exitCode = 1;
});
