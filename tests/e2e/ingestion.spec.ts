import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const origin = "http://localhost:5173";
const north = "20000000-0000-4000-8000-000000000001";
const south = "20000000-0000-4000-8000-000000000002";
const base = `/api/v1/workspaces/${north}/documents`;

test.skip(
  process.env.PB_INGESTION_ENABLED !== "true",
  "Requires the local ingestion stack",
);

test("upload private PDF and Dhivehi text, review anchors and deny a second tenant", async ({
  browser,
}, info) => {
  test.setTimeout(75_000);
  const password = process.env.PB_FIXTURE_PASSWORD;
  if (!password) throw new Error("Missing synthetic test password");
  const northContext = await browser.newContext({ baseURL: origin });
  const southContext = await browser.newContext({ baseURL: origin });
  try {
    const owner = await northContext.newPage();
    const viewer = await southContext.newPage();
    for (const [page, username, workspace] of [
      [owner, "north", north],
      [viewer, "south", south],
    ] as const) {
      await page.goto("/");
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.locator("#username").fill(username);
      await page.locator("#password").fill(password);
      await page.locator("#kc-login").click();
      await page.getByLabel("Select a workspace").selectOption(workspace);
      await page.goto("/library");
      await expect(
        page.getByRole("heading", { name: "Private library" }),
      ).toBeVisible();
    }
    await expect(
      viewer.getByRole("button", { name: "Upload", exact: true }),
    ).toHaveCount(0);

    for (const [file, anchor, body] of [
      ["english.pdf", "Page 1", "Synthetic PolicyBridge clause."],
      ["dhivehi.txt", "Line 1", "މިއީ ތަޖުރިބާއެއް."],
    ] as const) {
      const path = fileURLToPath(
        new URL(`../../fixtures/synthetic/ingestion/${file}`, import.meta.url),
      );
      const input = owner.getByLabel("PDF or text file");
      await input.focus();
      await expect(input).toBeFocused();
      await input.setInputFiles(path);
      const accepted = owner.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === base &&
          response.request().method() === "POST",
      );
      const upload = owner.getByRole("button", { name: "Upload", exact: true });
      await upload.focus();
      await upload.press("Enter");
      const response = await accepted;
      expect(response.status()).toBe(202);
      const { documentId } = await response.json();
      await expect(
        owner.getByRole("heading", { name: anchor, exact: true }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(owner.getByText(body, { exact: true })).toBeVisible();
      expect(
        (
          await southContext.request.get(`${base}/${documentId}/ingestion`)
        ).status(),
      ).toBe(404);
      expect(
        (
          await southContext.request.get(`${base}/${documentId}/download`)
        ).status(),
      ).toBe(404);
    }

    for (const width of [390, 1440]) {
      await owner.setViewportSize({ width, height: 900 });
      for (const locale of ["en", "dv"]) {
        await owner.goto("/settings");
        await owner.locator("main select").first().selectOption(locale);
        for (const theme of ["light", "dark"]) {
          await owner.goto("/settings");
          await owner.locator("main select").nth(1).selectOption(theme);
          await owner.goto("/library");
          await expect(owner.locator("html")).toHaveAttribute(
            "dir",
            locale === "dv" ? "rtl" : "ltr",
          );
          const results = await new AxeBuilder({ page: owner })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(results.violations).toEqual([]);
          expect(
            await owner.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width);
          await owner.screenshot({
            path: info.outputPath(`library-${width}-${theme}-${locale}.png`),
            fullPage: true,
          });
        }
      }
    }
  } finally {
    await northContext.close();
    await southContext.close();
  }
});
