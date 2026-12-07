import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";

const origin = "http://localhost:5173";
const north = "20000000-0000-4000-8000-000000000001";
const south = "20000000-0000-4000-8000-000000000002";

test.skip(
  process.env.PB_AUTH_ENABLED !== "true",
  "Requires the local identity stack",
);

test("sign-in, scoped access, revocation, expiration, callback replay and logout", async ({
  browser,
  request,
}) => {
  const password = process.env.PB_FIXTURE_PASSWORD;
  const adminUrl = process.env.PB_DATABASE_ADMIN_URL;
  if (!password || !adminUrl)
    throw new Error("Missing synthetic test configuration");

  const database = new Pool({ connectionString: adminUrl });
  const a = await browser.newContext({ baseURL: origin });
  const b = await browser.newContext({ baseURL: origin });
  const first = await a.newPage();
  const second = await b.newPage();
  let previousCallback = "";
  try {
    expect((await request.get("/api/v1/workspaces")).status()).toBe(401);
    expect(
      (
        await request.get("/api/v1/auth/callback?state=invalid&code=invalid")
      ).status(),
    ).toBe(400);

    for (const [page, username] of [
      [first, "north"],
      [second, "south"],
    ] as const) {
      await page.goto("/");
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.locator("#username").fill(username);
      await page.locator("#password").fill(password);
      const callback = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === "/api/v1/auth/callback",
      );
      await page.locator("#kc-login").click();
      previousCallback = (await callback).url();
      await expect(
        page.getByRole("button", { name: "Sign out" }),
      ).toBeVisible();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
        "policybridge.preferences",
      ]);
    }

    const allowedNorth = await a.request.get("/api/v1/workspaces");
    expect(await allowedNorth.json()).toEqual([
      { id: north, name: "Synthetic North", role: "owner" },
    ]);
    const allowedSouth = await b.request.get("/api/v1/workspaces");
    expect(await allowedSouth.json()).toEqual([
      { id: south, name: "Synthetic South", role: "viewer" },
    ]);
    expect((await a.request.get(`/api/v1/workspaces/${south}`)).status()).toBe(
      404,
    );
    expect((await b.request.get(`/api/v1/workspaces/${north}`)).status()).toBe(
      404,
    );
    expect(
      (
        await a.request.post("/api/v1/auth/logout", {
          headers: { origin: "https://example.invalid" },
        })
      ).status(),
    ).toBe(403);

    const documentDownload = `/api/v1/workspaces/${north}/documents/50000000-0000-4000-8000-000000000001/download`;
    if (process.env.PB_PRIVATE_DOCUMENT_ROOT) {
      const allowed = await a.request.get(documentDownload);
      expect(allowed.status()).toBe(200);
      expect(await allowed.text()).toBe("Synthetic PolicyBridge original.\n");
      expect((await b.request.get(documentDownload)).status()).toBe(404);
    }

    await first.getByLabel("Select a workspace").selectOption(north);
    await expect(first.getByRole("status")).toHaveText("Synthetic North");

    await database.query(
      "UPDATE memberships SET status = 'revoked' WHERE workspace_id = $1",
      [north],
    );
    expect((await a.request.get(`/api/v1/workspaces/${north}`)).status()).toBe(
      404,
    );
    expect(await (await a.request.get("/api/v1/workspaces")).json()).toEqual(
      [],
    );

    if (process.env.PB_PRIVATE_DOCUMENT_ROOT) {
      expect((await a.request.get(documentDownload)).status()).toBe(404);
    }

    const replay = await b.request.get(previousCallback);
    expect(replay.status()).toBe(400);
    await second.getByRole("button", { name: "Sign out" }).click();
    await expect(second.getByRole("link", { name: "Sign in" })).toBeVisible();
    expect((await b.request.get("/api/v1/workspaces")).status()).toBe(401);

    await database.query(
      "UPDATE sessions SET expires_at = now() WHERE user_id IN (SELECT user_id FROM memberships WHERE workspace_id = $1)",
      [north],
    );
    expect((await a.request.get("/api/v1/workspaces")).status()).toBe(401);
  } finally {
    try {
      await database.query(
        "UPDATE memberships SET status = 'active' WHERE workspace_id = $1",
        [north],
      );
    } finally {
      await database.end();
      await a.close();
      await b.close();
    }
  }
});

test("workspace UI at desktop and mobile sizes", async ({ page }, info) => {
  const password = process.env.PB_FIXTURE_PASSWORD;
  if (!password) throw new Error("Missing synthetic test password");

  await page.goto(origin);
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.locator("#username").fill("north");
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

  for (const [width, theme, locale] of [
    [1440, "light", "en"],
    [1440, "dark", "dv"],
    [390, "light", "dv"],
    [390, "dark", "en"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings");
    await page.locator("main select").nth(1).selectOption(theme);
    await page.locator("main select").first().selectOption(locale);
    await page.goto("/account");
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      locale === "dv" ? "rtl" : "ltr",
    );
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    expect(
      await page.locator("html").evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: info.outputPath(`workspace-${width}-${theme}-${locale}.png`),
      fullPage: true,
    });
  }
});
