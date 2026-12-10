import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { registerCorpus } from "./corpus.js";
import { corpusDigest, freezeCorpus } from "./corpus-export.js";
import type { ExportRow } from "./corpus-export.js";
import { parseCorpusImport } from "./corpus-import.js";

const north = "10000000-0000-4000-8000-000000000001";
const south = "10000000-0000-4000-8000-000000000002";
const wid = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const origin = "http://localhost:5173";
const base = `/api/v1/workspaces/${wid}/corpus`;
const urls = {
  admin: process.env.PB_CORPUS_TEST_ADMIN_URL,
  app: process.env.PB_CORPUS_TEST_APP_URL,
};
const permissions = {
  training: true,
  evaluation: true,
  commercial: true,
  redistribution: false,
};

function source(family: string) {
  return {
    title: `Synthetic ${family}`,
    publisher: "Synthetic fixture",
    provenance: "Test-only authored specimen",
    material: "original" as const,
    document: family,
    version: "v1",
    family,
    retrieved: "2026-12-07",
    sourceLicense: "test only",
    targetLicense: "test only",
    attribution: "Synthetic fixture",
  };
}
function content(index: number) {
  return {
    en: `Line ${index}.`,
    dv: `ލައިން ${index}.`,
    anchor: `line-${index}`,
    domain: "legal" as const,
    meaning: "",
    variants: "",
    consent: "Synthetic fixture permissions",
    entitiesEn: [],
    entitiesDv: [],
    alignment: 1,
  };
}

test("bounded CSV and JSONL preview accepts quoted text and rejects malformed rows", () => {
  const fixture = {
    sourceId: randomUUID(),
    consent: "synthetic fixture",
    origin: "synthetic" as const,
    reference: false,
    commit: false,
  };
  const csv = parseCorpusImport({
    ...fixture,
    format: "csv",
    data: 'en,dv,anchor,domain\r\n"Test, ""quote"".","މިއީ ޓެސްޓެއް.",anchor,general',
  });
  assert.equal(csv[0]?.entry?.content.en, 'Test, "quote".');
  const json = parseCorpusImport({
    ...fixture,
    format: "jsonl",
    data: '{"en":"Test","dv":"ޓެސްޓް","anchor":"line-1","domain":"general"}\n{bad',
  });
  assert.equal(json[0]?.entry?.content.alignment, 0);
  assert.equal(json[1]?.entry, null);
  assert.throws(
    () =>
      parseCorpusImport({
        ...fixture,
        format: "csv",
        data: 'en,dv,anchor,domain\n"unclosed',
      }),
    /Unclosed/,
  );
  assert.throws(
    () =>
      parseCorpusImport({
        ...fixture,
        format: "jsonl",
        data: Array(51).fill("{}").join("\n"),
      }),
    /50 rows/,
  );
});

function buildFreezeRows() {
  const family = (validation: boolean) => {
    for (let i = 0; i < 200; i++) {
      const name = `test-family-${i}`;
      const hash = corpusDigest(JSON.stringify([20261207, name]));
      if (parseInt(hash.slice(0, 8), 16) % 100 < 20 === validation) return name;
    }
    throw new Error("Missing deterministic family");
  };
  const training = source(family(false)),
    validation = source(family(true)),
    testSource = source("held-out-synthetic");
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  return Array.from({ length: 24 }, (_, index): ExportRow => {
    const group = index < 2 ? index : 2;
    return {
      id: randomUUID(),
      source_id: ids[group]!,
      creator_id: north,
      kind: "pair",
      origin: "human",
      reference: index >= 2,
      revision: 1,
      status: "reviewed",
      reviewer_id: south,
      metadata: [training, validation, testSource][group]!,
      rights: {
        status: "approved",
        revision: 1,
        evidence: "Test-only approval stub",
        permissions,
        reviewer: south,
      },
      content: {
        ...content(index + 101),
        domain: index === 23 ? "general" : "legal",
      },
    };
  });
}
test("corpus export uses the real CLI, freezes both directions, and is byte-reproducible", async () => {
  const rows = buildFreezeRows();
  const first = await freezeCorpus(rows);
  const second = await freezeCorpus(rows);
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.payload, second.payload);
  const { artifacts } = JSON.parse(first.payload);
  const manifest = JSON.parse(artifacts["manifest.json"]);
  const cases = JSON.parse(artifacts["benchmark.json"]);
  assert.equal(
    manifest.registrySha256,
    corpusDigest(artifacts["registry.json"]),
  );
  assert.equal(manifest.splits.train, 1);
  assert.equal(manifest.splits.validation, 1);
  assert.equal(manifest.splits.test, 22);
  assert.equal(cases.length, 44);
  assert.equal(
    cases.filter((item: { target: string }) => item.target === "dv").length,
    22,
  );
  assert.equal(artifacts["train.jsonl"].includes("held-out-synthetic"), false);
});

test(
  "corpus role gates, independent decisions, revision history and export revocation",
  {
    skip: !(urls.admin && urls.app) && "requires disposable Corpus Studio DB",
  },
  async (t) => {
    const admin = new Pool({ connectionString: urls.admin });
    const db = new Pool({ connectionString: urls.app });
    const app = createApp();
    registerCorpus(
      app,
      db,
      async (request) =>
        String(request.headers["test-user"] ?? "") || undefined,
      origin,
      async () => ({
        payload: '{"test":"snapshot fixture"}',
        sha256: corpusDigest('{"test":"snapshot fixture"}'),
      }),
    );
    t.after(async () => {
      await app.close();
      await Promise.all([admin.end(), db.end()]);
    });
    const send = (
      method: "GET" | "POST" | "PATCH",
      path: string,
      user = north,
      data?: object,
      from = origin,
    ) =>
      app.inject({
        method,
        url: path,
        headers: { "test-user": user, origin: from },
        payload: data,
      });
    const makeEntry = (
      sourceId: string,
      values: Partial<ReturnType<typeof content>> = {},
      originKind = "human",
      kind = "pair",
      reference = false,
    ) => ({
      sourceId,
      kind,
      origin: originKind,
      reference,
      content: { ...content(14), ...values },
    });
    assert.equal((await send("GET", base, "")).statusCode, 401);
    assert.equal(
      (await send("GET", base.replace(wid, other), north)).statusCode,
      404,
    );
    assert.equal(
      (await send("GET", base.replace(wid, other), south)).statusCode,
      404,
    );
    assert.equal(
      (
        await send(
          "POST",
          base + "/sources",
          north,
          source("test-family"),
          "https://example.invalid",
        )
      ).statusCode,
      403,
    );
    const created = await send(
      "POST",
      base + "/sources",
      north,
      source("api-fixture"),
    );
    assert.equal(created.statusCode, 200, created.body);
    const sourceId = created.json().id;
    assert.equal(
      (
        await send("POST", `${base}/sources/${sourceId}/rights`, north, {
          revision: 0,
          status: "approved",
          evidence: "Test approval",
          permissions,
        })
      ).statusCode,
      403,
    );
    const missingFreeze = await send("POST", base + "/snapshots", south, {});
    assert.equal(missingFreeze.statusCode, 422, missingFreeze.body);
    const pair = await send(
      "POST",
      base + "/entries",
      north,
      makeEntry(sourceId),
    );
    assert.equal(pair.statusCode, 200, pair.body);
    const id = pair.json().id;
    const changed = await send("PATCH", `${base}/entries/${id}`, north, {
      revision: 1,
      content: { ...content(14), meaning: "Revised test context" },
    });
    assert.equal(changed.statusCode, 200, changed.body);
    assert.equal(
      (
        await send("PATCH", `${base}/entries/${id}`, north, {
          revision: 1,
          content: content(15),
        })
      ).statusCode,
      409,
    );
    const submit = (entry: string, user: string, revision = 1) =>
      send("POST", `${base}/entries/${entry}/review`, user, {
        action: "submit",
        revision,
        reason: "Synthetic ready",
      });
    assert.equal((await submit(id, north, 2)).statusCode, 200);
    const approve = (entry: string, user: string, revision = 1) =>
      send("POST", `${base}/entries/${entry}/review`, user, {
        action: "approve",
        revision,
        reason: "Synthetic reviewed",
      });
    assert.equal((await approve(id, north, 2)).statusCode, 403);
    assert.equal((await approve(id, south, 2)).statusCode, 200);
    assert.equal(
      (await send("GET", `${base}/entries/${id}/history`, north)).json()
        .versions.length,
      2,
    );
    assert.equal(
      (await send("POST", base + "/snapshots", south, {})).statusCode,
      422,
    );
    const rights = (status: string, revision: number) =>
      send("POST", `${base}/sources/${sourceId}/rights`, south, {
        revision,
        status,
        evidence: "Synthetic decision evidence",
        permissions,
      });
    assert.equal((await rights("approved", 0)).statusCode, 200);
    const reference = await send(
      "POST",
      base + "/entries",
      south,
      makeEntry(sourceId, { anchor: "held-out-1" }, "human", "pair", true),
    );
    assert.equal(reference.statusCode, 200, reference.body);
    assert.equal(
      (
        await send(
          "GET",
          `${base}/entries/${reference.json().id}/history`,
          north,
        )
      ).statusCode,
      404,
    );
    assert.equal(
      (await send("GET", base + "/entries", north))
        .json()
        .entries.some((entry: { reference: boolean }) => entry.reference),
      false,
    );
    assert.equal(
      (await send("GET", base + "/entries", south))
        .json()
        .entries.some((entry: { reference: boolean }) => entry.reference),
      true,
    );
    assert.equal((await submit(reference.json().id, south)).statusCode, 200);
    assert.equal((await approve(reference.json().id, south)).statusCode, 409);
    const machine = await send(
      "POST",
      base + "/entries",
      north,
      makeEntry(sourceId, { anchor: "machine-1" }, "machine"),
    );
    assert.equal((await submit(machine.json().id, north)).statusCode, 200);
    assert.equal((await approve(machine.json().id, south)).statusCode, 422);
    const invalid = await send(
      "POST",
      base + "/entries",
      north,
      makeEntry(sourceId, { anchor: "mismatch", dv: "ލައިން 99." }),
    );
    assert.equal((await submit(invalid.json().id, north)).statusCode, 200);
    assert.equal((await approve(invalid.json().id, south)).statusCode, 422);
    assert.equal(
      (
        await send(
          "POST",
          base + "/entries",
          north,
          makeEntry(sourceId, { anchor: "term-1" }, "synthetic", "term"),
        )
      ).statusCode,
      200,
    );
    assert.equal(
      (await send("GET", base + "/entries?kind=term", north)).json().entries
        .length,
      1,
    );
    const input = {
      sourceId,
      format: "csv",
      data: "en,dv,anchor,domain\nLine 42.,ލައިން 42.,line-42,general",
      origin: "synthetic",
      reference: false,
      consent: "Test consent",
      commit: false,
    };
    assert.equal(
      (await send("POST", base + "/imports", north, input)).json().imported,
      0,
    );
    assert.equal(
      (
        await send("POST", base + "/imports", north, { ...input, commit: true })
      ).json().imported,
      1,
    );
    const duplicate = await send("POST", base + "/imports", north, input);
    assert.equal(duplicate.json().rows[0].reason, "duplicate");
    assert.equal(
      (await send("POST", base + "/imports", north, { ...input, commit: true }))
        .statusCode,
      422,
    );
    const snapshot = await send("POST", base + "/snapshots", south, {});
    assert.equal(snapshot.statusCode, 200, snapshot.body);
    const url = `${base}/snapshots/${snapshot.json().id}`;
    assert.equal((await send("GET", url, north)).statusCode, 403);
    assert.equal((await send("GET", url, south)).statusCode, 200);
    assert.equal((await rights("revoked", 1)).statusCode, 200);
    assert.equal((await send("GET", url, south)).statusCode, 404);
    assert.equal(
      (await send("GET", `${base}/sources/${sourceId}/history`, south)).json()
        .length,
      2,
    );
    const audit = await admin.query(
      "SELECT 1 FROM corpus_events WHERE workspace_id=$1 AND type='snapshot_downloaded'",
      [wid],
    );
    assert.equal(audit.rowCount, 1);
    await admin.query(
      "UPDATE memberships SET status='revoked' WHERE workspace_id=$1 AND user_id=$2",
      [wid, south],
    );
    try {
      assert.equal((await send("GET", base, south)).statusCode, 404);
    } finally {
      await admin.query(
        "UPDATE memberships SET status='active' WHERE workspace_id=$1 AND user_id=$2",
        [wid, south],
      );
    }
  },
);

test(
  "a personal owner can prepare a development dataset without gaining formal or cross-workspace access",
  { skip: !(urls.admin && urls.app) && "requires disposable Corpus Studio DB" },
  async (t) => {
    const admin = new Pool({ connectionString: urls.admin });
    const db = new Pool({ connectionString: urls.app });
    const app = createApp();
    t.after(async () => {
      await app.close();
      await Promise.all([admin.end(), db.end()]);
    });
    const personal = randomUUID();
    await admin.query(
      "INSERT INTO workspaces (id,name) VALUES ($1,'Synthetic personal test')",
      [personal],
    );
    await admin.query(
      "INSERT INTO memberships (workspace_id,user_id,role,status) VALUES ($1,$2,'owner','active'),($1,$3,'owner','active')",
      [personal, north, south],
    );
    await admin.query(
      "UPDATE workspaces SET corpus_personal_owner_id=$2 WHERE id=$1",
      [personal, north],
    );
    await admin.query(
      "INSERT INTO corpus_members (workspace_id,user_id,role) VALUES ($1,$2,'evaluator')",
      [personal, south],
    );
    registerCorpus(
      app,
      db,
      async (request) =>
        String(request.headers["test-user"] ?? "") || undefined,
      origin,
    );
    const endpoint = `/api/v1/workspaces/${personal}/corpus`;
    const send = (
      method: "GET" | "POST" | "PATCH",
      suffix: string,
      payload?: object,
      user = north,
    ) =>
      app.inject({
        method,
        url: endpoint + suffix,
        headers: { "test-user": user, origin },
        payload,
      });
    assert.equal((await send("GET", "")).json().mode, "personal");
    assert.equal((await send("GET", "", undefined, south)).statusCode, 404);
    const families = buildFreezeRows().slice(0, 2);
    const trainingPermissions = { ...permissions, commercial: false };
    const ids: string[] = [];
    for (const fixture of families) {
      const registered = await send("POST", "/sources", fixture.metadata);
      assert.equal(registered.statusCode, 200, registered.body);
      const sourceId = registered.json().id;
      ids.push(sourceId);
      const draft = {
        sourceId,
        kind: "pair",
        origin: "human",
        reference: false,
        content: fixture.content,
      };
      assert.equal(
        (await send("POST", "/entries", { ...draft, reference: true }))
          .statusCode,
        403,
      );
      const saved = await send("POST", "/entries", draft);
      assert.equal(saved.statusCode, 200, saved.body);
      const review = `/entries/${saved.json().id}/review`;
      const decision = { revision: 1, reason: "Synthetic owner check only" };
      assert.equal(
        (await send("POST", review, { ...decision, action: "approve" }))
          .statusCode,
        404,
      );
      assert.equal(
        (await send("POST", review, { ...decision, action: "owner-check" }))
          .statusCode,
        200,
      );
    }
    assert.equal((await send("POST", "/snapshots", {})).statusCode, 422);
    for (const id of ids) {
      const result = await send("POST", `/sources/${id}/rights`, {
        revision: 0,
        status: "approved",
        evidence: "Synthetic personal permission",
        permissions: trainingPermissions,
      });
      assert.equal(result.statusCode, 200, result.body);
    }
    const entries = (await send("GET", "/entries")).json().entries;
    assert.ok(
      entries.every(
        (row: ExportRow) =>
          row.status === "owner-checked" && row.reviewer_id === null,
      ),
    );
    const snapshot = await send("POST", "/snapshots", {});
    assert.equal(snapshot.statusCode, 200, snapshot.body);
    const download = `/snapshots/${snapshot.json().id}`;
    assert.equal(
      (await send("GET", download, undefined, south)).statusCode,
      404,
    );
    const bundle = (await send("GET", download)).json();
    assert.equal(bundle.mode, "personal-experiment");
    assert.equal(
      JSON.parse(bundle.artifacts["manifest.json"]).mode,
      "personal-experiment",
    );
    assert.equal(bundle.artifacts["benchmark.json"], undefined);
    assert.equal(
      JSON.parse(bundle.artifacts["train.jsonl"]).quality,
      "owner-checked",
    );
    assert.equal(
      (
        await send("POST", `/sources/${ids[0]}/rights`, {
          revision: 1,
          status: "revoked",
          evidence: "Synthetic revocation",
          permissions: trainingPermissions,
        })
      ).statusCode,
      200,
    );
    assert.equal((await send("GET", download)).statusCode, 404);
  },
);
