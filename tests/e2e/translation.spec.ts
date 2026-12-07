import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { Buffer } from "node:buffer";

test.skip(
  process.env.PB_TRANSLATION_EVALUATION !== "true",
  "Requires approved local translation evaluation",
);

test("upload, extract, generate with the offline model, save and record review", async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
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
    await page
      .getByLabel("Select a workspace")
      .selectOption("20000000-0000-4000-8000-000000000001");
    await page.goto("/library");
    await page.getByLabel("PDF or text file").setInputFiles({
      name: "translation-evaluation.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("The officer must notify the board within 14 days."),
    });
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await page
      .getByRole("link", { name: "Translate document" })
      .click({ timeout: 25_000 });
    await page.getByRole("button", { name: "Generate draft" }).click();
    await expect(
      page.getByText("Unreviewed draft", { exact: true }),
    ).toBeVisible({ timeout: 50_000 });
    const output = page.getByLabel("Draft text");
    await expect(output).not.toHaveValue("");
    const generated = await output.inputValue();
    await output.fill(generated + "\n14");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(
      page.getByRole("button", { name: "Save draft" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Mark reviewed" }).click();
    await expect(
      page.getByText("Human reviewed", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(output).toHaveValue(generated + "\n14");
    const translatedUrl = page.url();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const locale of ["en", "dv"]) {
        await page.goto("/settings");
        await page.locator("main select").first().selectOption(locale);
        for (const theme of ["light", "dark"]) {
          await page.goto("/settings");
          await page.locator("main select").nth(1).selectOption(theme);
          await page.goto(translatedUrl);
          await expect(page.locator("textarea")).toHaveValue(
            generated + "\n14",
          );
          expect(
            await page.locator("html").evaluate((el) => el.scrollWidth),
          ).toBeLessThanOrEqual(width);
          const accessibility = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(accessibility.violations.map((item) => item.id)).toEqual([]);
          await page.screenshot({
            path: info.outputPath(
              `translation-${width}-${theme}-${locale}.png`,
            ),
            fullPage: true,
          });
        }
      }
    }
    const workspace = page.locator(".workspace-access select");
    const selected = await workspace.inputValue();
    await workspace.selectOption("");
    await expect(page.locator("textarea")).toHaveCount(0);
    await workspace.selectOption(selected);
    await expect(page.locator("textarea")).toHaveValue(generated + "\n14");
    await page.getByRole("button", { name: "ލޮގްއައުޓް" }).click();
    await expect(page.locator("textarea")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
