import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { registerDocuments } from "./documents.js";
import { processIngestion } from "./ingestion-worker.js";

const north = "10000000-0000-4000-8000-000000000001";
const south = "10000000-0000-4000-8000-000000000002";
const workspace = "20000000-0000-4000-8000-000000000001";
const origin = "http://localhost:5173";
const base = `/api/v1/workspaces/${workspace}/documents`;
const urls = {
  admin: process.env.PB_INGESTION_TEST_ADMIN_URL,
  app: process.env.PB_INGESTION_TEST_APP_URL,
};

test(
  "uploads publish version-bound text and enforce current document access",
  {
    skip:
      !(urls.admin && urls.app) &&
      "requires a disposable PostgreSQL database with migration 003",
  },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "policybridge-ingestion-"));
    const root = join(directory, "objects");
    const alternate = join(directory, "missing");
    await mkdir(root);
    const admin = new Pool({ connectionString: urls.admin });
    const db = new Pool({ connectionString: urls.app });
    const app = createApp();
    registerDocuments(
      app,
      db,
      async (request) =>
        request.headers["test-user"] === south ? south : north,
      root,
      origin,
    );
    t.after(async () => {
      await app.close();
      await db.end();
      await admin.end();
      await rm(directory, { recursive: true, force: true });
    });
    const upload = (
      name: string,
      contents: Buffer,
      key: string = randomUUID(),
      from = north,
      requestOrigin = origin,
    ) => {
      const boundary = "policybridge-synthetic-test";
      return app.inject({
        method: "POST",
        url: base,
        headers: {
          origin: requestOrigin,
          "test-user": from,
          "idempotency-key": key,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
          ),
          contents,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
    };
    const status = (id: string, user = north) =>
      app.inject({
        url: `${base}/${id}/ingestion`,
        headers: { "test-user": user },
      });
    const fixture = (name: string) =>
      readFile(
        new URL(
          `../../../fixtures/synthetic/ingestion/${name}`,
          import.meta.url,
        ),
      );
    const pdf = await fixture("english.pdf");
    const txt = await fixture("dhivehi.txt");
    assert.equal(
      (await upload("paper.pdf", pdf, randomUUID(), south)).statusCode,
      403,
    );
    assert.equal(
      (
        await upload(
          "paper.pdf",
          pdf,
          randomUUID(),
          north,
          "https://example.invalid",
        )
      ).statusCode,
      403,
    );
    assert.equal((await upload("fake.pdf", txt)).statusCode, 415);
    assert.equal(
      (await upload("large.txt", Buffer.alloc(5 * 1024 * 1024 + 1, 97)))
        .statusCode,
      413,
    );
    assert.deepEqual(await readdir(root), []);
    await rename(root, alternate);
    assert.equal((await upload("missing.txt", txt)).statusCode, 500);
    await rename(alternate, root);

    await admin.query("REVOKE INSERT ON ingestion_jobs FROM policybridge_app");
    try {
      assert.equal((await upload("rollback.txt", txt)).statusCode, 500);
      assert.deepEqual(await readdir(root), []);
      assert.equal(
        (
          await admin.query(
            "SELECT 1 FROM documents WHERE title_en = 'rollback.txt'",
          )
        ).rowCount,
        0,
      );
    } finally {
      await admin.query("GRANT INSERT ON ingestion_jobs TO policybridge_app");
    }

    const key = randomUUID();
    const created = await upload("paper.pdf", pdf, key);
    assert.equal(created.statusCode, 202, created.body);
    const id = created.json().documentId;
    assert.equal((await upload("paper.pdf", pdf, key)).json().documentId, id);
    assert.equal((await upload("different.txt", txt, key)).statusCode, 409);
    assert.equal((await status(id)).json().status, "queued");
    assert.equal((await status(id, south)).statusCode, 404);
    assert.equal(await processIngestion(db, root), true);
    assert.deepEqual((await status(id)).json().anchors, [
      { kind: "page", number: 1, text: "Synthetic PolicyBridge clause." },
    ]);
    assert.equal((await status(id)).json().version, 1);
    const original = await app.inject({ url: `${base}/${id}/download` });
    assert.deepEqual(original.rawPayload, pdf);

    const textUpload = await upload("dhivehi.txt", txt);
    assert.equal(textUpload.statusCode, 202);
    const textId = textUpload.json().documentId;
    assert.equal(await processIngestion(db, root), true);
    assert.equal((await status(textId)).json().anchors[0].text, "މިއީ ތަޖުރިބާއެއް.");

    const blank = Buffer.from(
      pdf
        .toString("latin1")
        .replace(
          "BT /F1 14 Tf 28 160 Td (Synthetic PolicyBridge clause.) Tj ET",
          (commands) => " ".repeat(commands.length),
        ),
      "latin1",
    );
    const scanned = await upload("blank.pdf", blank);
    assert.equal(scanned.statusCode, 202);
    assert.equal(await processIngestion(db, root), true);
    assert.equal(
      (await status(scanned.json().documentId)).json().status,
      "needs_ocr",
    );

    const expired = await upload("expired.txt", txt);
    assert.equal(expired.statusCode, 202);
    const expiredId = expired.json().documentId;
    await admin.query(
      `
      UPDATE ingestion_jobs SET status = 'processing', attempts = 2,
        lease_id = $2, lease_until = now() - interval '1 second'
      WHERE document_id = $1`,
      [expiredId, randomUUID()],
    );
    await processIngestion(db, root);
    assert.equal((await status(expiredId)).json().status, "failed");

    const corrupt = await upload(
      "corrupt.pdf",
      Buffer.from("%PDF-1.7\ninvalid"),
    );
    assert.equal(corrupt.statusCode, 202);
    const badId = corrupt.json().documentId;
    assert.equal(await processIngestion(db, root), true);
    assert.equal((await status(badId)).json().status, "queued");
    assert.equal(await processIngestion(db, root), true);
    assert.equal((await status(badId)).json().status, "failed");
    assert.ok(
      (await readdir(root)).every((file) => !file.startsWith(".quarantine")),
    );

    await admin.query(
      "DELETE FROM document_acl WHERE workspace_id = $1 AND document_id = $2 AND user_id = $3",
      [workspace, id, north],
    );
    assert.equal((await status(id)).statusCode, 404);
    assert.equal((await upload("paper.pdf", pdf, key)).statusCode, 404);
    await admin.query(
      "UPDATE memberships SET status = 'revoked' WHERE workspace_id = $1 AND user_id = $2",
      [workspace, north],
    );
    try {
      assert.equal((await status(textId)).statusCode, 404);
    } finally {
      await admin.query(
        "UPDATE memberships SET status = 'active' WHERE workspace_id = $1 AND user_id = $2",
        [workspace, north],
      );
    }
  },
);
