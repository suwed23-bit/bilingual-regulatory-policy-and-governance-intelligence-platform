import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.skip(
  process.env.PB_CORPUS_ENABLED !== "true",
  "Requires the disposable Corpus Studio stack",
);
const wid = "20000000-0000-4000-8000-000000000001";

test("Corpus Studio creates, edits and reviews a draft and shows responsive bilingual evidence", async ({
  browser,
}, info) => {
  test.setTimeout(240_000);
  const writer = await browser.newContext({ baseURL: "http://localhost:5173" });
  const review = await browser.newContext({ baseURL: "http://localhost:5173" });
  try {
    const page = await writer.newPage();
    const reviewer = await review.newPage();
    for (const [target, username] of [
      [page, "north"],
      [reviewer, "south"],
    ] as const) {
      await target.goto("/");
      await target.getByRole("link", { name: "Sign in" }).click();
      await target.locator("#username").fill(username);
      await target
        .locator("#password")
        .fill(process.env.PB_FIXTURE_PASSWORD ?? "");
      await target.locator("#kc-login").click();
      await target.getByLabel("Select a workspace").selectOption(wid);
      await target.goto("/corpus");
      await expect(
        target.getByRole("button", { name: "Bilingual pairs" }),
      ).toBeVisible();
    }
    const suffix = String(Date.now());
    const title = `Synthetic Studio ${suffix}`;
    for (const [name, value] of Object.entries({
      "Source title": title,
      "Publisher or contributor": "Synthetic test",
      "Document identifier": `synthetic-${suffix}`,
      "Document edition": "1",
      "Document family": `synthetic-family-${suffix}`,
      "Source license": "Fixture license",
      "Target license": "Fixture license",
      Attribution: "Synthetic contributor",
      "Origin and version evidence": "Local synthetic exercise",
      "Record date": "2026-12-07",
    }))
      await page.getByLabel(name, { exact: true }).fill(value);
    await page.getByLabel(/I confirm this source/).check();
    await page.getByRole("button", { name: "Save source" }).click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Bilingual pairs" }).click();
    await page
      .getByLabel("Source version")
      .selectOption({ label: `${title} · 1` });
    await page.getByLabel("Text origin").selectOption("synthetic");
    await page.getByLabel("English text").fill("Line 14.");
    await page.getByLabel("Dhivehi text").fill("ލައިން 14.");
    const anchor = `synthetic-anchor-${suffix}-${"long".repeat(14)}`;
    await page.getByLabel("Source anchor").fill(anchor);
    await page
      .getByLabel("Contributor consent and rights evidence")
      .fill("Synthetic exercise");
    await page.getByLabel("Alignment score (0–1)").fill("1");
    await page.getByRole("button", { name: "Save draft" }).click();
    const listed = page.getByRole("button", { name: new RegExp(anchor) });
    await listed.click();
    await page
      .getByLabel("Meaning or context")
      .fill("Revised synthetic context");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(
      page.getByRole("heading", { name: /Selected entry/ }),
    ).toHaveCount(0);
    await listed.click();
    await expect(page.getByLabel("Meaning or context")).toHaveValue(
      "Revised synthetic context",
    );
    await page
      .getByLabel("Review reason")
      .fill("Synthetic pair ready for review");
    await page.getByRole("button", { name: "Record review" }).click();
    await expect(
      page.getByRole("heading", { name: /Selected entry/ }),
    ).toHaveCount(0);
    await reviewer.reload();
    await reviewer.getByRole("button", { name: "Review queue" }).click();
    await reviewer.getByRole("button", { name: new RegExp(anchor) }).click();
    await reviewer
      .getByLabel("Review reason")
      .fill("Independent synthetic check");
    await reviewer.getByRole("button", { name: "Record review" }).click();
    await expect(
      reviewer.getByRole("heading", { name: /Selected entry/ }),
    ).toHaveCount(0);
    await page.reload();
    await page.getByRole("button", { name: "Bilingual pairs" }).click();
    await expect(
      page.getByRole("button", { name: new RegExp(`${anchor}.*Reviewed`) }),
    ).toBeVisible();
    for (const width of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const locale of ["en", "dv"]) {
        for (const theme of ["light", "dark"]) {
          // The settings controls are covered in the foundation suite.
          await page.evaluate(
            (overrides) => {
              const key = "policybridge.preferences";
              const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
              localStorage.setItem(
                key,
                JSON.stringify({ ...saved, ...overrides }),
              );
            },
            { locale, theme },
          );
          await page.reload();
          await expect(page.locator("html")).toHaveAttribute(
            "dir",
            locale === "dv" ? "rtl" : "ltr",
          );
          await page
            .getByRole("button", {
              name: locale === "dv" ? "ދެބަސް ޖޯޑުތައް" : "Bilingual pairs",
            })
            .click();
          await page.getByRole("button", { name: new RegExp(anchor) }).click();
          await expect(page.locator('textarea[name="en"]')).toHaveValue(
            "Line 14.",
          );
          expect(
            await page.locator("html").evaluate((el) => el.scrollWidth),
          ).toBeLessThanOrEqual(width);
          if (width < 768) {
            const heading = page.locator(".corpus-block h3");
            await heading.evaluate((element) =>
              element.scrollIntoView({ block: "center" }),
            );
            const rect = await heading.boundingBox();
            const shortcuts = await page
              .locator(".mobile-shortcuts")
              .boundingBox();
            expect(rect).not.toBeNull();
            expect(shortcuts).not.toBeNull();
            expect(rect!.y).toBeGreaterThanOrEqual(0);
            expect(rect!.y + rect!.height).toBeLessThan(shortcuts!.y);
            const button = page.getByRole("button", {
              name: new RegExp(anchor),
            });
            const status = button.locator("span");
            expect(
              await status.evaluate(
                (element) => element.scrollWidth - element.clientWidth,
              ),
            ).toBeLessThanOrEqual(1);
          }
          const axe = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(
            axe.violations.map((item) => ({
              id: item.id,
              nodes: item.nodes.map((node) => node.target),
            })),
          ).toEqual([]);
          await page.screenshot({
            path: info.outputPath(`corpus-${width}-${theme}-${locale}.png`),
            fullPage: true,
          });
        }
      }
    }
    const select = reviewer.getByLabel("Select a workspace");
    await select.selectOption("20000000-0000-4000-8000-000000000002");
    await expect(
      reviewer.getByText("Corpus access is unavailable in this workspace."),
    ).toBeVisible();
    await expect(reviewer.getByText(title, { exact: true })).toHaveCount(0);
  } finally {
    await writer.close();
    await review.close();
  }
});

test("Personal Development Mode is available to a single provisioned owner", async ({
  browser,
}, info) => {
  test.skip(
    !process.env.PB_E2E_PERSONAL_WORKSPACE,
    "Requires a disposable personal workspace",
  );
  const context = await browser.newContext({
    baseURL: "http://localhost:5173",
    viewport: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("link", { name: "Sign in" }).click();
    await page.locator("#username").fill("north");
    await page.locator("#password").fill(process.env.PB_FIXTURE_PASSWORD ?? "");
    await page.locator("#kc-login").click();
    await page
      .getByLabel("Select a workspace")
      .selectOption({ label: process.env.PB_E2E_PERSONAL_WORKSPACE! });
    await page.goto("/corpus");
    await expect(
      page.getByRole("heading", { name: "Personal Development Mode" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Review queue" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Experiment datasets" }).click();
    await page.getByRole("button", { name: "Prepare dataset" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "documented training rights",
    );
    await page.screenshot({
      path: info.outputPath("personal-development-390-en.png"),
    });
  } finally {
    await context.close();
  }
});
