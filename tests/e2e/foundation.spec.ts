import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [360, 390, 768, 1024, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    for (const locale of ["en", "dv"] as const) {
      test(`${width}px ${theme} ${locale}`, async ({ page }, info) => {
        const external: string[] = [];
        await page.route("**/*", (route) => {
          if (new URL(route.request().url()).hostname === "127.0.0.1")
            return route.continue();
          external.push(route.request().url());
          return route.abort();
        });
        await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
        await page.goto("/settings");
        await page.getByLabel("Appearance").selectOption(theme);
        await page.getByLabel("Language").selectOption(locale);
        const root = page.locator("html");
        await expect(root).toHaveAttribute(
          "dir",
          locale === "dv" ? "rtl" : "ltr",
        );
        await expect(root).toHaveAttribute("data-theme", theme);
        expect(
          await root.evaluate((node) => node.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        if (width === 390 || width === 1440) {
          await page.screenshot({
            path: info.outputPath("foundation.png"),
            fullPage: true,
          });
          const results = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(results.violations).toEqual([]);
        }
        expect(external).toEqual([]);
      });
    }
  }
}

test("keyboard skip link, system theme, saved preferences and proxied API", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/settings");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  await page.getByLabel("Appearance").selectOption("light");
  await page.reload();
  await expect(page.getByLabel("Appearance")).toHaveValue("light");
  const health = await request.get("/api/v1/health");
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({ status: "ok" });
});
