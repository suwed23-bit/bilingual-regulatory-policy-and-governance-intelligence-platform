import { registerConnections } from "./connections.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { registerDocuments } from "./documents.js";
import { processIngestion } from "./ingestion-worker.js";
import { readSpans, suggestProvisions } from "./provisions.js";

const north = "10000000-0000-4000-8000-000000000001";
const south = "10000000-0000-4000-8000-000000000002";
const workspace = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const origin = "http://localhost:5173";
const prefix = `/api/v1/workspaces/${workspace}`;
const base = `${prefix}/legal`;
const adminUrl = process.env.PB_LEGAL_TEST_ADMIN_URL;
const appUrl = process.env.PB_LEGAL_TEST_APP_URL;

test("source anchor offsets preserve exact Unicode and reject reversed and broken spans", () => {
  const first = { kind: "line" as const, number: 1, text: "1. މާއްދާ 😀" };
  const second = {
    kind: "line" as const,
    number: 2,
    text: "(a) Synthetic text.",
  };
  const full = {
    kind: first.kind,
    number: 1,
    start: 0,
    end: first.text.length,
  };
  assert.equal(readSpans([first, second], [full]), first.text);
  assert.throws(
    () => readSpans([first, second], [{ ...full, end: full.end - 1 }]),
    /INVALID_SOURCE_SPAN/,
  );
  assert.throws(
    () => readSpans([first, second], [{ ...full, number: 2 }, full]),
    /INVALID_SOURCE_SPAN/,
  );
  assert.deepEqual(
    suggestProvisions([first, second]).map(({ kind }) => kind),
    ["section", "subsection"],
  );
});

test(
  "staged law import, exact clause review and rights/ACL revocation",
  {
    skip:
      !(adminUrl && appUrl) &&
      "requires disposable PostgreSQL with migration 007",
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "pb-legal-test-"));
    const admin = new Pool({ connectionString: adminUrl });
    const db = new Pool({ connectionString: appUrl });
    const app = createApp();
    const old = process.env.PB_LEGAL_ENABLED;
    process.env.PB_LEGAL_ENABLED = "true";
    t.after(async () => {
      if (old === undefined) delete process.env.PB_LEGAL_ENABLED;
      else process.env.PB_LEGAL_ENABLED = old;
      await app.close();
      await Promise.all([admin.end(), db.end()]);
      await rm(root, { recursive: true, force: true });
    });
    await admin.query(
      "INSERT INTO legal_curators VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [workspace, north],
    );
    registerDocuments(
      app,
      db,
      async (request) =>
        request.headers["test-user"] === south
          ? south
          : request.headers["test-user"] === north
            ? north
            : undefined,
      root,
      origin,
    );
    const connectionsEnabled = process.env.PB_CONNECTIONS_ENABLED === "true";
    if (connectionsEnabled)
      registerConnections(
        app,
        db,
        async (request) => {
          const user = request.headers["test-user"];
          return user === north || user === south ? user : undefined;
        },
        origin,
      );
    const send = (
      method: "GET" | "POST",
      url: string,
      payload?: object,
      user = north,
    ) =>
      app.inject({
        method,
        url,
        payload,
        headers: { origin, "test-user": user },
      });
    const metadata = {
      title: "Synthetic Provision Act",
      number: "SYN/1",
      jurisdiction: "Synthetic",
      issuer: "Synthetic test only",
      edition: "v1",
      language: "dv",
      url: null,
      published: null,
      effective: null,
      status: "unknown",
      authority: "original",
      verified: false,
      synthetic: true,
    };
    assert.equal(
      (await send("POST", `${base}/sources`, metadata, south)).statusCode,
      404,
    );
    assert.equal(
      (await send("GET", `${base}/sources`, undefined, "anonymous")).statusCode,
      401,
    );
    assert.equal(
      (await send("GET", `/api/v1/workspaces/${other}/legal/sources`))
        .statusCode,
      404,
    );
    const created = await send("POST", `${base}/sources`, metadata);
    assert.equal(created.statusCode, 200, created.body);
    const source = created.json().id;
    const sourcePath = `${base}/sources/${source}`;
    const body = "1. މާއްދާ first synthetic text\n(a) ދެވަނަ second synthetic text";
    const key = randomUUID();
    const upload = (url: string, uploadKey = key) =>
      app.inject({
        method: "POST",
        url,
        headers: {
          origin,
          "test-user": north,
          "idempotency-key": uploadKey,
          "content-type": "multipart/form-data; boundary=synthetic-legal",
        },
        payload: `--synthetic-legal\r\nContent-Disposition: form-data; name="file"; filename="synthetic.txt"\r\nContent-Type: text/plain\r\n\r\n${body}\r\n--synthetic-legal--\r\n`,
      });
    assert.equal((await upload(`${sourcePath}/import`)).statusCode, 403);
    const rights = {
      revision: 1,
      decision: "permitted",
      evidence: "Synthetic fixture only",
      acquisition: true,
      storage: true,
      indexing: true,
      display: true,
      export: true,
    };
    assert.equal(
      (
        await send("POST", `${sourcePath}/rights`, {
          ...rights,
          display: false,
        })
      ).statusCode,
      400,
    );
    assert.equal(
      (await send("POST", `${sourcePath}/rights`, rights)).statusCode,
      200,
    );
    const imported = await upload(`${sourcePath}/import`);
    assert.equal(imported.statusCode, 202, imported.body);
    const doc = imported.json().documentId;
    assert.equal((await upload(`${sourcePath}/import`)).json().documentId, doc);
    assert.equal((await upload(`${prefix}/documents`)).statusCode, 404);
    assert.equal(await processIngestion(db, root), true);
    assert.equal(
      (await send("GET", `${prefix}/documents/${doc}/ingestion`)).statusCode,
      404,
    );
    assert.equal(
      (await send("GET", `${prefix}/documents/${doc}/download`)).statusCode,
      404,
    );
    const version = `${base}/instruments/${doc}/versions/1`;
    const detail = await send("GET", version);
    assert.equal(detail.statusCode, 200, detail.body);
    const lines = body.split("\n");
    assert.equal(detail.json().anchors[0].text, lines[0]);
    assert.equal((await send("GET", `${version}/original`)).body, body);
    const draft = (line: number) => ({
      number: String(line),
      kind: "section",
      order: line,
      parent: null,
      spans: [
        { kind: "line", number: line, start: 0, end: lines[line - 1]!.length },
      ],
      correction: null,
      reviewed: true,
    });
    const changes = `${version}/provisions/revisions`;
    const saved = await send("POST", changes, {
      action: "create",
      before: [],
      drafts: [draft(1), draft(2)],
    });
    assert.equal(saved.statusCode, 200, saved.body);
    const [first, second] = saved.json().revisions;
    const exact = `${base}/instruments/${doc}/provision-versions/${first.id}`;
    const query = `${base}/search?q=${encodeURIComponent("މާއްދާ")}`;
    assert.equal((await send("GET", query)).json().items.length, 1);
    const connections = `${prefix}/connections`;
    let connectionId: string | undefined;
    if (connectionsEnabled) {
      const policyUpload = await upload(`${prefix}/documents`, randomUUID());
      assert.equal(policyUpload.statusCode, 202, policyUpload.body);
      const policy = policyUpload.json().documentId;
      assert.equal(await processIngestion(db, root), true);
      const input = {
        legal: {
          kind: "provision",
          documentId: doc,
          sequence: 1,
          provisionId: first.id,
          revision: 1,
        },
        policy: {
          kind: "passage",
          documentId: policy,
          sequence: 1,
          anchorKind: "line",
          anchorNumber: 1,
          start: 0,
          end: lines[0]!.length,
        },
        relation: "implements",
        rationale: "Synthetic manual link",
      };
      assert.equal(
        (await send("POST", connections, input, south)).statusCode,
        404,
      );
      assert.equal(
        (
          await send("POST", connections, {
            ...input,
            policy: { ...input.policy, end: 900 },
          })
        ).statusCode,
        400,
      );
      const connected = await send("POST", connections, input);
      assert.equal(connected.statusCode, 201, connected.body);
      connectionId = connected.json().id;
      assert.equal((await send("POST", connections, input)).statusCode, 409);
      assert.equal(
        (await send("GET", connections, undefined, south)).json().items.length,
        0,
      );
      assert.equal(
        (await send("GET", `/api/v1/workspaces/${other}/connections`)).json()
          .items.length,
        0,
      );
      assert.equal(
        (await send("GET", `${connections}?documentId=${policy}`)).json()
          .items[0].passage,
        lines[0],
      );
      const edit = `${connections}/${connectionId}/revisions`;
      const updates = await Promise.all(
        ["First", "Second"].map((rationale) =>
          send("POST", edit, { revision: 1, action: "revise", rationale }),
        ),
      );
      assert.deepEqual(updates.map((r) => r.statusCode).sort(), [204, 409]);
      await admin.query(
        "DELETE FROM document_acl WHERE (workspace_id,document_id,user_id)=($1,$2,$3)",
        [workspace, policy, north],
      );
      assert.equal((await send("GET", connections)).json().items.length, 0);
      assert.equal(
        (await send("POST", edit, { revision: 2, action: "retract" }))
          .statusCode,
        404,
      );
      await admin.query("INSERT INTO document_acl VALUES ($1,$2,$3)", [
        workspace,
        policy,
        north,
      ]);
    }
    const samples = [];
    for (let sample = 0; sample < 20; sample++) {
      const start = performance.now();
      assert.equal((await send("GET", query)).statusCode, 200);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    t.diagnostic(
      `Local search p95, 20 requests against one synthetic instrument: ${samples[18]!.toFixed(1)} ms`,
    );
    await admin.query(
      "DELETE FROM document_acl WHERE (workspace_id,document_id,user_id)=($1,$2,$3)",
      [workspace, doc, north],
    );
    assert.equal((await send("GET", `${exact}/1`)).statusCode, 404);
    assert.equal((await send("GET", query)).json().items.length, 0);
    await admin.query("INSERT INTO document_acl VALUES ($1,$2,$3)", [
      workspace,
      doc,
      north,
    ]);
    const revised = await send("POST", changes, {
      action: "revise",
      before: [first],
      drafts: [{ ...draft(1), correction: "Owner-corrected synthetic text" }],
    });
    assert.equal(revised.statusCode, 200, revised.body);
    assert.equal((await send("GET", `${exact}/1`)).json().corrected_text, null);
    assert.equal(
      (await send("GET", `${exact}/2`)).json().source_text,
      lines[0],
    );
    assert.equal(
      (
        await send("POST", changes, {
          action: "revise",
          before: [first],
          drafts: [draft(1)],
        })
      ).statusCode,
      409,
    );
    if (connectionId) {
      const response = await send(
        "GET",
        `${connections}?connectionId=${connectionId}`,
      );
      assert.equal(response.json().items[0].legalStale, true);
      assert.equal(response.json().items[0].legal.revision, 1);
    }
    const merge = await send("POST", changes, {
      action: "merge",
      before: [revised.json().revisions[0], second],
      drafts: [{ ...draft(1), spans: [...draft(1).spans, ...draft(2).spans] }],
    });
    assert.equal(merge.statusCode, 200, merge.body);
    assert.equal(
      (await send("GET", `${exact}/2`)).json().successors[0].action,
      "merge",
    );
    const split = await send("POST", changes, {
      action: "split",
      before: merge.json().revisions,
      drafts: [draft(1), draft(2)],
    });
    assert.equal(split.statusCode, 200, split.body);
    assert.equal(
      (
        await send("POST", `${sourcePath}/rights`, {
          ...rights,
          revision: 2,
          decision: "revoked",
        })
      ).statusCode,
      200,
    );
    assert.equal((await send("GET", query)).json().items.length, 0);
    assert.equal((await send("GET", `${version}/original`)).statusCode, 404);
    assert.equal((await send("GET", `${exact}/1`)).statusCode, 404);
    if (connectionId)
      assert.equal((await send("GET", connections)).json().items.length, 0);
  },
);
