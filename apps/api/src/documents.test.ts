import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { registerDocuments } from "./documents.js";

const north = "10000000-0000-4000-8000-000000000001";
const south = "10000000-0000-4000-8000-000000000002";
const northWorkspace = "20000000-0000-4000-8000-000000000001";
const southWorkspace = "20000000-0000-4000-8000-000000000002";
const original = "50000000-0000-4000-8000-000000000001";
const restricted = "50000000-0000-4000-8000-000000000002";
const southDocument = "50000000-0000-4000-8000-000000000003";
const key = "60000000-0000-4000-8000-000000000001";

test(
  "private documents enforce live tenant and document permissions",
  {
    skip:
      !process.env.PB_DOCUMENT_TEST_ADMIN_URL &&
      "requires a disposable seeded PostgreSQL database",
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "policybridge-documents-"));
    const source = new URL(
      `../../../fixtures/synthetic/documents/${key}`,
      import.meta.url,
    );
    await copyFile(source, join(root, key));
    const db = new Pool({
      connectionString: process.env.PB_DOCUMENT_TEST_APP_URL,
    });
    const admin = new Pool({
      connectionString: process.env.PB_DOCUMENT_TEST_ADMIN_URL,
    });
    const app = createApp();
    registerDocuments(
      app,
      db,
      async (request) => {
        const user = request.headers["test-user"];
        return user === north || user === south ? user : undefined;
      },
      root,
    );
    t.after(async () => {
      await app.close();
      await db.end();
      await admin.end();
      await rm(root, { recursive: true, force: true });
    });

    const list = `/api/v1/workspaces/${northWorkspace}/documents`;
    const download = `${list}/${original}/download`;
    const get = (url: string, user?: string) =>
      app.inject({ url, headers: user ? { "test-user": user } : {} });
    assert.equal((await get(list)).statusCode, 401);
    assert.deepEqual((await get(list, south)).json(), []);
    assert.equal((await get(`${list}/${original}`, south)).statusCode, 404);
    assert.equal((await get(download, south)).statusCode, 404);
    assert.equal(
      (
        await get(
          `/api/v1/workspaces/${southWorkspace}/documents/${southDocument}`,
          north,
        )
      ).statusCode,
      404,
    );
    const detail = (await get(`${list}/${original}`, north)).json();
    assert.equal(detail.version.sequence, 1);
    assert.ok(!JSON.stringify(detail).includes(key));
    const result = await get(download, north);
    assert.equal(result.statusCode, 200);
    assert.equal(result.headers["cache-control"], "private, no-store");
    assert.match(String(result.headers["content-disposition"]), /^attachment/);
    assert.equal(result.body, "Synthetic PolicyBridge original.\n");
    assert.equal((await get(`${list}/${restricted}`, north)).statusCode, 200);
    assert.equal(
      (await get(`${list}?limit=1&after=${original}`, north)).json()[0].id,
      restricted,
    );

    await unlink(join(root, key));
    assert.equal((await get(download, north)).statusCode, 404);
    await symlink(source.pathname, join(root, key));
    assert.equal((await get(download, north)).statusCode, 404);
    await unlink(join(root, key));
    await copyFile(source, join(root, key));

    try {
      await admin.query(
        "DELETE FROM document_acl WHERE workspace_id = $1 AND document_id = $2 AND user_id = $3",
        [northWorkspace, restricted, north],
      );
      assert.equal((await get(`${list}/${restricted}`, north)).statusCode, 404);
      assert.deepEqual(
        (await get(`${list}?limit=1&after=${original}`, north)).json(),
        [],
      );
      await admin.query(
        "UPDATE memberships SET status = 'revoked' WHERE workspace_id = $1 AND user_id = $2",
        [northWorkspace, north],
      );
      assert.equal((await get(download, north)).statusCode, 404);
      assert.deepEqual((await get(list, north)).json(), []);
    } finally {
      await admin.query(
        "UPDATE memberships SET status = 'active' WHERE workspace_id = $1 AND user_id = $2",
        [northWorkspace, north],
      );
      await admin.query(
        "INSERT INTO document_acl VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [northWorkspace, restricted, north],
      );
    }
  },
);
