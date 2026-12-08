import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const workspace = "20000000-0000-4000-8000-000000000001";
test.skip(
  process.env.PB_LEGAL_ENABLED !== "true",
  "Requires a disposable Migration 007 stack",
);

test("import a restricted synthetic law, review and reopen an exact clause, and search in Thaana", async ({
  browser,
}, info) => {
  test.setTimeout(105_000);
  const context = await browser.newContext({
    baseURL: "http://localhost:5173",
  });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("link", { name: "Sign in" }).click();
    await page.locator("#username").fill("north");
    await page.locator("#password").fill(process.env.PB_FIXTURE_PASSWORD ?? "");
    await page.locator("#kc-login").click();
    await page.getByLabel("Select a workspace").selectOption(workspace);
    await page.goto("/legal-framework");
    await expect(page).toHaveURL(/\/legal-library$/);
    const title = `Synthetic Education Fixture ${Date.now()}`;
    await page.getByText("Register a source", { exact: true }).click();
    for (const [label, value] of Object.entries({
      Title: title,
      "Instrument number": "SYN/1",
      Jurisdiction: "Synthetic workspace",
      Issuer: "Synthetic publisher",
      Edition: "v1",
    }))
      await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel("Synthetic fixture", { exact: true }).check();
    await page.getByRole("button", { name: "Save source" }).click();
    const source = page.locator("summary").filter({ hasText: title });
    await source.click();
    await page
      .getByLabel("Rights evidence")
      .fill("Synthetic original for browser verification");
    for (const label of [
      "Acquisition",
      "Storage",
      "Indexing",
      "Restricted display",
      "Report export",
    ])
      await page.getByLabel(label, { exact: true }).check();
    await page.getByRole("button", { name: "Record reuse decision" }).click();
    const text = "1. މާއްދާ synthetic source evidence";
    await page.getByLabel("Original PDF or TXT").setInputFiles({
      name: "synthetic.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(text),
    });
    await page.getByRole("button", { name: "Import original" }).click();
    await page.getByRole("link", { name: new RegExp(title) }).click();
    const instrument = new URL(page.url()).pathname;
    const doc = instrument.split("/").at(-1);
    const api = `/api/v1/workspaces/${workspace}/legal/instruments/${doc}`;
    await expect
      .poll(
        () =>
          page.evaluate(async (path) => {
            const response = await fetch(path);
            return response.ok ? (await response.json()).status : null;
          }, api),
        { timeout: 30_000 },
      )
      .toBe("ready");
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByRole("link", { name: "Review provisions" }).click();
    await page
      .getByRole("button", { name: "Add provision", exact: true })
      .click();
    await page.getByLabel("Provision number", { exact: true }).fill("1");
    await page
      .getByLabel("I checked this provision against the original")
      .check();
    await page.getByRole("button", { name: "Save revision" }).click();
    await expect(
      page.getByRole("heading", { name: "Exact provision revision" }),
    ).toBeVisible();
    const citation = new URL(page.url()).pathname;
    await page.getByRole("button", { name: "Revise provision" }).click();
    await page
      .getByLabel("Correction", { exact: true })
      .fill("މާއްދާ reviewed correction");
    await page.getByRole("button", { name: "Save revision" }).click();
    await expect(
      page.getByText("މާއްދާ reviewed correction", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Search reviewed provisions").fill("މާއްދާ");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible();
    await page.goto(citation);
    await expect(page.getByText("A newer revision exists.")).toBeVisible();
    await expect(page.getByText(text, { exact: true })).toHaveCount(2);
    const routes = [
      { name: "library", path: instrument },
      { name: "clause", path: citation },
    ];
    for (const setup of [
      { width: 390, locale: "dv", theme: "dark" },
      { width: 1440, locale: "en", theme: "light" },
      { width: 390, locale: "en", theme: "light" },
      { width: 1440, locale: "dv", theme: "dark" },
      { width: 390, locale: "dv", theme: "light" },
      { width: 1440, locale: "en", theme: "dark" },
      { width: 390, locale: "en", theme: "dark" },
      { width: 1440, locale: "dv", theme: "light" },
    ]) {
      await page.setViewportSize({ width: setup.width, height: 900 });
      await page.evaluate(({ locale, theme }) => {
        const key = "policybridge.preferences";
        const prior = JSON.parse(localStorage.getItem(key) ?? "{}");
        localStorage.setItem(key, JSON.stringify({ ...prior, locale, theme }));
      }, setup);
      for (const route of routes) {
        await page.goto(route.path);
        await expect(
          page.getByRole("heading", { name: title, exact: true }),
        ).toBeVisible();
        expect(
          await page.locator("html").evaluate((html) => html.scrollWidth),
        ).toBeLessThanOrEqual(setup.width);
        if (route.name === "clause" && setup.width < 768) {
          const heading = page.locator("[data-exact-provision]");
          await heading.evaluate((element) =>
            element.scrollIntoView({ block: "center" }),
          );
          const titleBox = (await heading.boundingBox())!;
          const navBox = (await page
            .locator(".mobile-shortcuts")
            .boundingBox())!;
          expect(titleBox.y).toBeGreaterThanOrEqual(0);
          expect(titleBox.y + titleBox.height).toBeLessThan(navBox.y);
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
          path: info.outputPath(
            `${route.name}-${setup.width}-${setup.locale}-${setup.theme}.png`,
          ),
          fullPage: true,
        });
      }
    }
  } finally {
    await context.close();
  }
});
