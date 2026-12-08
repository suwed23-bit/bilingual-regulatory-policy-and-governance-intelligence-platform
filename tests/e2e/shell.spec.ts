import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("desktop navigation, deep links, collapse and planned modules", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  for (const [label, path] of [
    ["Home", "/"],
    ["AI Assistant", "/assistant"],
    ["Translator", "/translator"],
    ["Document Library", "/library"],
    ["Knowledge Graph", "/knowledge-graph"],
    ["Legal Framework", "/legal-framework"],
    ["Clause Explorer", "/clause-explorer"],
    ["Conflicts & Gaps", "/conflicts-gaps"],
    ["Impact Analysis", "/impact-analysis"],
    ["Compliance", "/compliance"],
    ["Corpus Studio", "/corpus"],
    ["Terminology", "/terminology"],
    ["Policy Builder", "/policy-builder"],
    ["History", "/history"],
    ["Settings", "/settings"],
    ["Account", "/account"],
  ] as const) {
    const link = nav.getByRole("link", { name: label, exact: true });
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(
      page.getByRole("heading", { name: label, exact: true }),
    ).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/knowledge-graph");
  await expect(page.getByText(/Planned\./)).toBeVisible();
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Toggle sidebar" }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("mobile keyboard drawer and configurable shortcuts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  const bar = page.getByRole("navigation", { name: "Mobile shortcuts" });
  await expect(bar.getByRole("link").first()).toHaveAccessibleName("Home");
  await page.getByRole("button", { name: "Translator move up" }).click();
  await expect(bar.getByRole("link").first()).toHaveAccessibleName(
    "Translator",
  );
  await page.getByRole("button", { name: "Remove Home" }).click();
  await page.getByLabel("Add shortcut").selectOption("settings");
  await page.reload();
  await expect(bar.getByRole("link", { name: "Settings" })).toBeVisible();
  const more = bar.getByRole("button", { name: "More" });
  await more.focus();
  await more.press("Enter");
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link")).toHaveCount(16);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(more).toBeFocused();
  await page.getByRole("button", { name: "Reset preferences" }).click();
  await expect(bar.getByRole("link").first()).toHaveAccessibleName("Home");
});

for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const) {
  for (const theme of ["light", "dark"]) {
    for (const locale of ["en", "dv"]) {
      test(`shell evidence ${width} ${theme} ${locale}`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height });
        await page.goto("/settings");
        await page.getByLabel("Appearance").selectOption(theme);
        await page.getByLabel("Language").selectOption(locale);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        for (const [name, path] of [
          ["home", "/"],
          ["translator", "/translator"],
          ["settings", "/settings"],
          ["account", "/account"],
        ] as const) {
          await page.goto(path);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: info.outputPath(`${name}.png`),
            fullPage: true,
          });
          expect(
            await page.locator("html").evaluate((el) => el.scrollWidth),
          ).toBeLessThanOrEqual(width);
          const result = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze();
          expect(
            result.violations.map((item) => ({
              id: item.id,
              nodes: item.nodes.map((node) => node.target),
            })),
          ).toEqual([]);
        }
        await page.goto("/");
        if (width === 390) {
          await page.locator(".mobile-menu").click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.screenshot({ path: info.outputPath("drawer.png") });
        } else {
          await page.locator(".sidebar-heading button").click();
          await expect(page.locator(".sidebar-heading button")).toHaveAttribute(
            "aria-expanded",
            "false",
          );
          await page.screenshot({ path: info.outputPath("collapsed.png") });
        }
      });
    }
  }
}
