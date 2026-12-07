import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { registerTranslation } from "./translation.js";
import { startTranslationWorker } from "./translation-worker.js";

const north = "10000000-0000-4000-8000-000000000001";
const south = "10000000-0000-4000-8000-000000000002";
const workspace = "20000000-0000-4000-8000-000000000001";
const origin = "http://localhost:5173";
const urls = {
  admin: process.env.PB_TRANSLATION_TEST_ADMIN_URL,
  app: process.env.PB_TRANSLATION_TEST_APP_URL,
};

test(
  "translation leases, revisions, reviews and live tenant access",
  {
    skip:
      !(urls.admin && urls.app) &&
      "Requires a disposable database at migration 004",
    timeout: 20_000,
  },
  async (t) => {
    const db = new Pool({ connectionString: urls.app });
    const admin = new Pool({ connectionString: urls.admin });
    const app = createApp();
    const doc = randomUUID();
    const object = randomUUID();
    const hash = "0".repeat(64);
    const base = `/api/v1/workspaces/${workspace}/documents/${doc}/translation/1`;
    t.after(async () => {
      await app.close();
      try {
        await admin.query(
          "DELETE FROM translation_revisions WHERE document_id=$1",
          [doc],
        );
        await admin.query("DELETE FROM translation_jobs WHERE document_id=$1", [
          doc,
        ]);
        await admin.query("DELETE FROM ingestion_jobs WHERE document_id=$1", [
          doc,
        ]);
        await admin.query("DELETE FROM document_acl WHERE document_id=$1", [
          doc,
        ]);
        await admin.query(
          "DELETE FROM document_versions WHERE document_id=$1",
          [doc],
        );
        await admin.query("DELETE FROM documents WHERE id=$1", [doc]);
      } finally {
        await Promise.all([db.end(), admin.end()]);
      }
    });
    await admin.query(
      "INSERT INTO documents (workspace_id,id,title_en,title_dv,visibility,owner_id,creator_id) VALUES ($1,$2,'Synthetic draft','Synthetic draft','restricted',$3,$3)",
      [workspace, doc, north],
    );
    await admin.query(
      "INSERT INTO document_acl (workspace_id,document_id,user_id) VALUES ($1,$2,$3)",
      [workspace, doc, north],
    );
    await admin.query(
      "INSERT INTO document_versions (workspace_id,document_id,sequence,object_key,sha256,byte_size) VALUES ($1,$2,1,$3,$4,5)",
      [workspace, doc, object, hash],
    );
    await admin.query(
      `INSERT INTO ingestion_jobs (workspace_id,document_id,uploader_id,request_key,object_key,sha256,byte_size,media,status,version_sequence,anchors)
    VALUES ($1,$2,$3,$4,$5,$6,5,'text','ready',1,$7)`,
      [
        workspace,
        doc,
        north,
        randomUUID(),
        object,
        hash,
        JSON.stringify([
          { kind: "line", number: 1, text: "Synthetic source." },
          { kind: "line", number: 2, text: "Retry source." },
        ]),
      ],
    );

    let calls = 0;
    registerTranslation(
      app,
      db,
      async (request) =>
        request.headers["test-user"] === south ? south : north,
      origin,
      true,
    );
    startTranslationWorker(app, db, {
      model: "synthetic test fixture",
      async translate(source) {
        calls++;
        if (source === "Retry source.") throw new Error("Test failure");
        return "Synthetic draft output";
      },
    });
    const send = (
      method: "GET" | "POST" | "PATCH",
      anchor = 1,
      options: { user?: string; from?: string; body?: object } = {},
    ) =>
      app.inject({
        method,
        url: `${base}/${anchor}/en`,
        headers: {
          origin: options.from ?? origin,
          "test-user": options.user ?? north,
        },
        payload: options.body,
      });
    async function waitFor(anchor: number, expected: string) {
      for (let i = 0; i < 60; i++) {
        const response = await send("GET", anchor);
        assert.equal(response.statusCode, 200, response.body);
        const draft = response.json();
        if (draft.status === expected) return draft;
        await setTimeout(150);
      }
      assert.fail(`Draft did not reach ${expected}`);
    }
    assert.equal((await send("POST", 1, { user: south })).statusCode, 404);
    assert.equal(
      (await send("POST", 1, { from: "https://example.invalid" })).statusCode,
      403,
    );
    const queued = await send("POST");
    assert.equal(queued.statusCode, 202, queued.body);
    assert.equal((await send("POST")).statusCode, 200);
    assert.equal((await waitFor(1, "ready")).text, "Synthetic draft output");
    const saved = await send("PATCH", 1, {
      body: { revision: 1, text: "Human correction", reviewed: true },
    });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.equal(
      (
        await send("PATCH", 1, {
          body: { revision: 1, text: "Stale correction", reviewed: false },
        })
      ).statusCode,
      409,
    );
    assert.equal((await send("GET")).json().reviewed, true);
    assert.equal((await send("GET", 1, { user: south })).statusCode, 404);
    assert.equal((await send("POST", 2)).statusCode, 202);
    await waitFor(2, "failed");
    assert.equal(calls, 3);
    await admin.query(
      "DELETE FROM document_acl WHERE workspace_id=$1 AND document_id=$2",
      [workspace, doc],
    );
    assert.equal((await send("GET")).statusCode, 404);
    assert.equal(
      (
        await send("PATCH", 1, {
          body: { revision: 2, text: "Revoked", reviewed: false },
        })
      ).statusCode,
      404,
    );
  },
);
