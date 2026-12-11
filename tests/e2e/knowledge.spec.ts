import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

test.skip(
  process.env.PB_KNOWLEDGE_ENABLED !== "true",
  "Requires a disposable owner and knowledge database",
);

test("owner saves and searches a private structured law", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const origin = process.env.PB_E2E_KNOWLEDGE_ORIGIN ?? "http://localhost:5173";
  const workspace = "20000000-0000-4000-8000-000000000001";
  const otherWorkspace = "20000000-0000-4000-8000-000000000002";
  const url = `${origin}/api/v1/workspaces/${workspace}/knowledge`;
  const password = process.env.PB_FIXTURE_PASSWORD!;
  await page.goto(origin);
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.locator("#username").fill("north");
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await page.getByLabel("Select a workspace").selectOption(workspace);
  await expect(page.getByRole("link", { name: "Add knowledge" })).toBeVisible();
  await page.getByRole("link", { name: "Add knowledge" }).click();
  const title = `Synthetic law ${randomUUID()}`;
  const text = "12. Preserve the synthetic record.\nމާއްދާ ދިހަ";
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Paste original text").fill(text);
  const editor = page.getByLabel("Editable full text");
  await editor.evaluate((area: HTMLTextAreaElement) =>
    area.setSelectionRange(0, 34),
  );
  await page
    .getByRole("button", { name: "Add selected text as provision" })
    .click();
  await page.getByLabel("Number", { exact: true }).fill("12-A");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/library\/knowledge\/[a-f0-9-]+$/);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const entryId = new URL(page.url()).pathname.split("/").at(-1);
  const endpoint = `${url}/${entryId}`;
  const stored = await page.request.get(endpoint);
  expect(stored.ok()).toBeTruthy();
  const original = await stored.json();
  expect(original.originalText).toBe(text);
  const headers = { origin };
  const draft = { ...original.draft, text: `${text}\nSynthetic correction.` };
  const responses = await Promise.all([
    page.request.put(endpoint, {
      headers,
      data: { draft, expectedRevision: 1 },
    }),
    page.request.put(endpoint, {
      headers,
      data: { draft, expectedRevision: 1 },
    }),
  ]);
  expect(responses.map((response) => response.status()).sort()).toEqual([
    200, 409,
  ]);
  const invalid = await page.request.put(endpoint, {
    headers,
    data: {
      draft: { ...draft, provisions: [{ ...draft.provisions[0], end: 99999 }] },
      expectedRevision: 2,
    },
  });
  expect(invalid.status()).toBe(400);
  expect(
    (
      await page.request.get(endpoint.replace(workspace, otherWorkspace))
    ).status(),
  ).toBe(404);
  const anonymous = await browser.newContext({
    extraHTTPHeaders: test.info().project.use.extraHTTPHeaders,
  });
  expect((await anonymous.request.get(endpoint)).status()).toBe(401);
  await anonymous.close();
  await page.goto(`${origin}/library`);
  for (const term of ["12-A", "މާއްދާ", title]) {
    await page.getByLabel("Search knowledge").fill(term);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  }
  const readerPath = `/library/knowledge/${entryId}`;
  for (const locale of ["en", "dv"]) {
    for (const theme of ["light", "dark"]) {
      for (const width of [390, 1440]) {
        await page.evaluate(
          ({ locale, theme }) => {
            const existing: unknown = JSON.parse(
              localStorage.getItem("policybridge.preferences") ?? "{}",
            );
            localStorage.setItem(
              "policybridge.preferences",
              JSON.stringify({ ...(existing as object), locale, theme }),
            );
          },
          { locale, theme },
        );
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin + readerPath);
        await expect(page.getByRole("heading", { name: title })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute(
          "dir",
          locale === "dv" ? "rtl" : "ltr",
        );
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(
          await page.locator("html").evaluate((element) => element.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: info.outputPath(`reader-${locale}-${theme}-${width}.png`),
          fullPage: true,
        });
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(results.violations).toEqual([]);
      }
    }
  }
  const admin = new Pool({
    connectionString: process.env.PB_DATABASE_ADMIN_URL,
  });
  try {
    await admin.query(
      "UPDATE memberships SET status='revoked' WHERE workspace_id=$1",
      [workspace],
    );
    expect((await page.request.get(endpoint)).status()).toBe(404);
    expect(await (await page.request.get(url)).json()).toEqual([]);
    expect(
      (
        await page.request.put(endpoint, {
          headers,
          data: { draft, expectedRevision: 2 },
        })
      ).status(),
    ).toBe(404);
  } finally {
    await admin.query(
      "UPDATE memberships SET status='active' WHERE workspace_id=$1",
      [workspace],
    );
    await admin.end();
  }
});
