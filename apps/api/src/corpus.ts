import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  corpusContentSchema,
  corpusEntrySchema,
  corpusRightsSchema,
  corpusRightsInputSchema,
  corpusRoleSchema,
  corpusSourceSchema,
  corpusStatusSchema,
} from "../../../packages/contracts/src/index.js";
import { corpusDigest, freezeCorpus } from "./corpus-export.js";
import type { ExportRow } from "./corpus-export.js";
import { importSchema, parseCorpusImport } from "./corpus-import.js";

type Role = z.infer<typeof corpusRoleSchema>;
type Entry = z.infer<typeof corpusEntrySchema>;
type Content = z.infer<typeof corpusContentSchema>;
const params = z.object({ workspaceId: z.uuid(), id: z.uuid().optional() });
const transitions = z.strictObject({
  action: z.enum(["submit", "approve", "reject", "owner-check"]),
  revision: z.number().int().positive(),
  reason: z.string().trim().min(1).max(600),
});
const browserList = z.object({
  kind: z.enum(["pair", "term"]).default("pair"),
  status: corpusStatusSchema.optional(),
  after: z.uuid().optional(),
});
const base = "/api/v1/workspaces/:workspaceId/corpus";
const rows = `SELECT e.id,e.source_id,e.creator_id,e.kind,e.origin,e.reference,e.revision,e.status,e.reviewer_id,v.content
FROM corpus_entries e JOIN corpus_entry_versions v ON (v.workspace_id,v.entry_id,v.revision)=(e.workspace_id,e.id,e.revision)
WHERE e.workspace_id=$1`;
const exportRows = `SELECT e.id,e.source_id,e.creator_id,e.kind,e.origin,e.reference,e.revision,e.status,e.reviewer_id,
  v.content,s.metadata,s.rights
FROM corpus_entries e JOIN corpus_entry_versions v ON (v.workspace_id,v.entry_id,v.revision)=(e.workspace_id,e.id,e.revision)
JOIN corpus_sources s ON (s.workspace_id,s.id)=(e.workspace_id,e.source_id)
WHERE e.workspace_id=$1 AND e.kind='pair' AND e.origin='human'
  AND s.rights_status='approved'
  AND CASE WHEN $2 THEN e.status='owner-checked' AND NOT e.reference
           AND s.rights->'permissions'->>'training'='true'
           ELSE e.status='reviewed' AND s.rights->'permissions'->>'commercial'='true'
           AND CASE WHEN e.reference THEN s.rights->'permissions'->>'evaluation'='true'
                    ELSE s.rights->'permissions'->>'training'='true' END END
ORDER BY e.id LIMIT 1001`;

class CorpusError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

interface Access {
  db: PoolClient;
  wid: string;
  user: string;
  roles: Role[];
  personal: boolean;
  id?: string;
}

const requireRole = (access: Access, ...roles: Role[]) => {
  if (!roles.some((role) => access.roles.includes(role)))
    throw new CorpusError(403, "CORPUS_ROLE_REQUIRED");
};
const requireDatasetAccess = (access: Access) => {
  if (!access.personal) requireRole(access, "evaluator");
};
const missing = () => new CorpusError(404, "CORPUS_RECORD_NOT_FOUND");
const conflict = () => new CorpusError(409, "CORPUS_CONFLICT");

function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new CorpusError(400, "CORPUS_INVALID_INPUT");
  return result.data;
}

async function audit(
  access: Access,
  type: string,
  target: string,
  metadata: object = {},
) {
  await access.db.query(
    "INSERT INTO corpus_events (workspace_id,actor_id,type,target_id,metadata) VALUES ($1,$2,$3,$4,$5)",
    [access.wid, access.user, type, target, metadata],
  );
}

async function newEntry(access: Access, entry: Entry) {
  if (entry.reference) requireRole(access, "evaluator");
  else requireRole(access, "contributor", "admin");
  const source = await access.db.query(
    "SELECT 1 FROM corpus_sources WHERE workspace_id=$1 AND id=$2 AND rights_status NOT IN ('denied','revoked')",
    [access.wid, entry.sourceId],
  );
  if (!source.rowCount) throw missing();
  const result = await access.db.query<{ id: string }>(
    `INSERT INTO corpus_entries (workspace_id,source_id,creator_id,kind,origin,reference)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [
      access.wid,
      entry.sourceId,
      access.user,
      entry.kind,
      entry.origin,
      entry.reference,
    ],
  );
  const id = result.rows[0]!.id;
  await addVersion(access, id, 1, entry.content);
  return id;
}
async function addVersion(
  access: Access,
  id: string,
  revision: number,
  content: Content,
) {
  await access.db.query(
    "INSERT INTO corpus_entry_versions (workspace_id,entry_id,revision,content,actor_id) VALUES ($1,$2,$3,$4,$5)",
    [access.wid, id, revision, content, access.user],
  );
}

async function entryById(access: Access) {
  const result = await access.db.query(
    `${rows} AND e.id=$2 AND (NOT e.reference OR $3)`,
    [access.wid, access.id, access.roles.includes("evaluator")],
  );
  if (!result.rows[0]) throw missing();
  return result.rows[0];
}

function verifyReview(content: Content, kind: string) {
  const numeric = (text: string) =>
    (text.match(/[+-]?\p{Nd}+(?:[.,]\p{Nd}+)*(?:\s*%)?/gu) ?? [])
      .map((value) =>
        value
          .replace(/[\u0660-\u0669\u06f0-\u06f9]/gu, (char) =>
            String(char.charCodeAt(0) % 16),
          )
          .replace(/\s/g, ""),
      )
      .sort()
      .join("|");
  const personal =
    /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}|\+\d[\d ()-]{7,}\d|\bA\d{6}\b/iu;
  if (
    !/[A-Za-z]/u.test(content.en) ||
    !/[\u0780-\u07a5]/u.test(content.dv) ||
    personal.test(content.en) ||
    personal.test(content.dv) ||
    content.entitiesEn.some((term) => !content.en.includes(term)) ||
    content.entitiesDv.some((term) => !content.dv.includes(term)) ||
    (kind === "pair" &&
      (content.alignment < 0.9 || numeric(content.en) !== numeric(content.dv)))
  )
    throw new CorpusError(422, "CORPUS_REVIEW_VALIDATION");
}

export function registerCorpus(
  app: FastifyInstance,
  pool: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  origin: string,
  freeze = freezeCorpus,
) {
  let freezing = false;
  async function transaction(
    request: FastifyRequest,
    operation: (access: Access) => Promise<unknown>,
    serialized = request.method !== "GET",
  ) {
    if (request.method !== "GET" && request.headers.origin !== origin)
      throw new CorpusError(403, "CORPUS_ORIGIN");
    const user = await principal(request);
    if (!user) throw new CorpusError(401, "CORPUS_SIGN_IN");
    const { workspaceId: wid, id } = parse(params, request.params);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      if (serialized)
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 511))",
          [wid],
        );
      const result = await db.query<{
        role: Role | null;
        personal_owner: string | null;
        workspace_role: string;
      }>(
        `SELECT c.role, to_jsonb(w)->>'corpus_personal_owner_id' AS personal_owner, m.role AS workspace_role
        FROM memberships m JOIN workspaces w ON w.id=m.workspace_id
        LEFT JOIN corpus_members c ON c.workspace_id=m.workspace_id AND c.user_id=m.user_id
          AND (c.role<>'evaluator' OR NOT EXISTS (
            SELECT 1 FROM corpus_entries authored
            WHERE authored.workspace_id=c.workspace_id AND authored.creator_id=c.user_id AND NOT authored.reference
          ))
        WHERE m.workspace_id=$1 AND m.user_id=$2 AND m.status='active'`,
        [wid, user],
      );
      const membership = result.rows[0];
      const personal = !!membership?.personal_owner;
      if (
        personal &&
        (membership.personal_owner !== user ||
          membership.workspace_role !== "owner")
      )
        throw missing();
      const granted = result.rows.flatMap((row) =>
        row.role ? [row.role] : [],
      );
      const authors = granted.some(
        (role) => role === "contributor" || role === "admin",
      );
      const roles: Role[] = personal
        ? ["contributor", "rights"]
        : granted.filter((role) => role !== "evaluator" || !authors);
      if (!roles.length) throw missing();
      const resultBody = await operation({
        db,
        wid,
        user,
        roles,
        personal,
        id,
      });
      await db.query("COMMIT");
      return resultBody;
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      db.release();
    }
  }

  void app.register(async (routes) => {
    routes.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    routes.setErrorHandler((error, request, reply) => {
      if (error instanceof CorpusError)
        return reply.code(error.status).send({ code: error.code });
      if (
        error &&
        typeof error === "object" &&
        "statusCode" in error &&
        typeof error.statusCode === "number" &&
        error.statusCode < 500
      )
        return reply
          .code(error.statusCode)
          .send({ code: "CORPUS_INVALID_INPUT" });
      request.log.error("Corpus request failed");
      return reply.code(500).send({ code: "CORPUS_ERROR" });
    });
    routes.get(base, (request) =>
      transaction(request, async ({ db, wid, roles, user, personal }) => {
        const sources = await db.query(
          `SELECT id,creator_id,metadata,rights_status,rights_revision FROM corpus_sources
        WHERE workspace_id=$1 ORDER BY id LIMIT 100`,
          [wid],
        );
        const counts = await db.query<{ status: string; count: number }>(
          `SELECT status,count(*)::int AS count
        FROM corpus_entries WHERE workspace_id=$1 AND (NOT reference OR $2) GROUP BY status`,
          [wid, roles.includes("evaluator")],
        );
        return {
          mode: personal ? "personal" : "organization",
          roles,
          user,
          sources: sources.rows,
          counts: Object.fromEntries(
            counts.rows.map((row) => [row.status, row.count]),
          ),
        };
      }),
    );
    routes.post(`${base}/sources`, (request) =>
      transaction(request, async (access) => {
        requireRole(access, "contributor", "admin");
        const value = parse(corpusSourceSchema, request.body);
        const count = await access.db.query(
          "SELECT 1 FROM corpus_sources WHERE workspace_id=$1 OFFSET 99 LIMIT 1",
          [access.wid],
        );
        if (count.rowCount) throw new CorpusError(409, "CORPUS_LIMIT");
        const result = await access.db.query<{ id: string }>(
          `INSERT INTO corpus_sources (workspace_id,creator_id,metadata)
        VALUES ($1,$2,$3) RETURNING id`,
          [access.wid, access.user, value],
        );
        const id = result.rows[0]!.id;
        await audit(access, "source_created", id);
        return { id };
      }),
    );
    routes.post(`${base}/sources/:id/rights`, (request) =>
      transaction(request, async (access) => {
        requireRole(access, "rights");
        const value = parse(
          access.personal ? corpusRightsInputSchema : corpusRightsSchema,
          request.body,
        );
        if (
          access.personal &&
          value.status === "approved" &&
          !value.permissions.training &&
          !value.permissions.evaluation
        )
          throw new CorpusError(400, "CORPUS_INVALID_INPUT");
        const result = await access.db.query(
          `UPDATE corpus_sources SET rights_status=$3,rights=$4,rights_revision=rights_revision+1
        WHERE workspace_id=$1 AND id=$2 AND (creator_id<>$5 OR $7) AND rights_revision=$6
        AND CASE WHEN $3='revoked' THEN rights_status='approved' ELSE rights_status IN ('pending','denied') END`,
          [
            access.wid,
            access.id,
            value.status,
            { ...value, reviewer: access.user },
            access.user,
            value.revision,
            access.personal,
          ],
        );
        if (!result.rowCount) throw conflict();
        if (value.status === "revoked")
          await access.db.query(
            "UPDATE corpus_snapshots SET invalidated_at=now() WHERE workspace_id=$1 AND invalidated_at IS NULL",
            [access.wid],
          );
        await audit(access, "rights_" + value.status, access.id!, value);
        return { ok: true };
      }),
    );
    routes.get(`${base}/entries`, (request) =>
      transaction(request, async (access) => {
        const query = parse(browserList, request.query);
        const result = await access.db.query(
          `${rows} AND e.kind=$2 AND (NOT e.reference OR $3)
        AND ($4::text IS NULL OR e.status=$4) AND ($5::uuid IS NULL OR e.id>$5) ORDER BY e.id LIMIT 26`,
          [
            access.wid,
            query.kind,
            access.roles.includes("evaluator"),
            query.status ?? null,
            query.after ?? null,
          ],
        );
        return {
          entries: result.rows.slice(0, 25),
          next: result.rows.length > 25 ? result.rows[24].id : null,
        };
      }),
    );
    routes.get(`${base}/entries/:id/history`, (request) =>
      transaction(request, async (access) => {
        await entryById(access);
        const versions = await access.db.query(
          "SELECT revision,actor_id,created_at FROM corpus_entry_versions WHERE workspace_id=$1 AND entry_id=$2 ORDER BY revision DESC LIMIT 25",
          [access.wid, access.id],
        );
        const events = await access.db.query(
          "SELECT actor_id,type,metadata,created_at FROM corpus_events WHERE workspace_id=$1 AND target_id=$2 AND type LIKE 'entry_%' ORDER BY id DESC LIMIT 25",
          [access.wid, access.id],
        );
        return { versions: versions.rows, events: events.rows };
      }),
    );
    routes.get(`${base}/sources/:id/history`, (request) =>
      transaction(request, async (access) => {
        const source = await access.db.query(
          "SELECT 1 FROM corpus_sources WHERE workspace_id=$1 AND id=$2",
          [access.wid, access.id],
        );
        if (!source.rowCount) throw missing();
        const history = await access.db.query(
          "SELECT actor_id,type,metadata,created_at FROM corpus_events WHERE workspace_id=$1 AND target_id=$2 AND type LIKE 'rights_%' ORDER BY id DESC LIMIT 25",
          [access.wid, access.id],
        );
        return history.rows;
      }),
    );
    routes.post(`${base}/entries`, (request) =>
      transaction(request, async (access) => {
        const count = await access.db.query(
          "SELECT 1 FROM corpus_entries WHERE workspace_id=$1 OFFSET 999 LIMIT 1",
          [access.wid],
        );
        if (count.rowCount) throw new CorpusError(409, "CORPUS_LIMIT");
        return {
          id: await newEntry(access, parse(corpusEntrySchema, request.body)),
        };
      }),
    );
    routes.patch(`${base}/entries/:id`, (request) =>
      transaction(request, async (access) => {
        const update = parse(
          z.strictObject({
            revision: z.number().int().positive(),
            content: corpusContentSchema,
          }),
          request.body,
        );
        const entry = await entryById(access);
        if (entry.reference) requireRole(access, "evaluator");
        else requireRole(access, "contributor", "admin");
        if (
          entry.creator_id !== access.user ||
          entry.revision !== update.revision ||
          ![
            "draft",
            "rejected",
            ...(access.personal ? ["owner-checked"] : []),
          ].includes(entry.status)
        )
          throw conflict();
        await access.db.query(
          "UPDATE corpus_entries SET status='draft',revision=revision+1,reviewer_id=NULL WHERE workspace_id=$1 AND id=$2",
          [access.wid, access.id],
        );
        await addVersion(
          access,
          access.id!,
          entry.revision + 1,
          update.content,
        );
        return { ok: true };
      }),
    );
    routes.post(`${base}/entries/:id/review`, (request) =>
      transaction(request, async (access) => {
        const value = parse(transitions, request.body);
        const entry = await entryById(access);
        if (value.revision !== entry.revision) throw conflict();
        if (access.personal) {
          if (value.action !== "owner-check" || entry.reference)
            throw missing();
          if (entry.creator_id !== access.user || entry.status !== "draft")
            throw conflict();
          verifyReview(entry.content, entry.kind);
          await access.db.query(
            "UPDATE corpus_entries SET status='owner-checked' WHERE workspace_id=$1 AND id=$2",
            [access.wid, access.id],
          );
        } else if (value.action === "owner-check") {
          throw missing();
        } else if (value.action === "submit") {
          if (entry.reference) requireRole(access, "evaluator");
          else requireRole(access, "contributor", "admin");
          if (entry.creator_id !== access.user || entry.status !== "draft")
            throw conflict();
          await access.db.query(
            "UPDATE corpus_entries SET status='submitted' WHERE workspace_id=$1 AND id=$2",
            [access.wid, access.id],
          );
        } else {
          requireRole(access, "reviewer");
          if (entry.creator_id === access.user || entry.status !== "submitted")
            throw conflict();
          if (value.action === "approve") {
            if (entry.origin === "machine")
              throw new CorpusError(422, "CORPUS_MACHINE_DRAFT");
            verifyReview(entry.content, entry.kind);
          }
          await access.db.query(
            "UPDATE corpus_entries SET status=$3,reviewer_id=$4 WHERE workspace_id=$1 AND id=$2",
            [
              access.wid,
              access.id,
              value.action === "approve" ? "reviewed" : "rejected",
              access.user,
            ],
          );
        }
        await audit(access, "entry_" + value.action, access.id!, {
          revision: value.revision,
          reason: value.reason,
        });
        return { ok: true };
      }),
    );
    routes.post(`${base}/imports`, { bodyLimit: 600_000 }, (request) =>
      transaction(request, async (access) => {
        const input = parse(importSchema, request.body);
        if (input.reference) requireRole(access, "evaluator");
        else requireRole(access, "contributor", "admin");
        let imports: ReturnType<typeof parseCorpusImport>;
        try {
          imports = parseCorpusImport(input);
        } catch {
          throw new CorpusError(400, "CORPUS_IMPORT_FORMAT");
        }
        const sources = await access.db.query(
          "SELECT 1 FROM corpus_sources WHERE workspace_id=$1 AND id=$2 AND rights_status NOT IN ('denied','revoked')",
          [access.wid, input.sourceId],
        );
        if (!sources.rowCount) throw missing();
        const existing = await access.db.query<{ content: Content }>(
          `${rows} AND e.kind='pair' AND e.source_id=$2 AND e.reference=$3`,
          [access.wid, input.sourceId, input.reference],
        );
        const key = (value: Content) =>
          JSON.stringify([
            value.anchor.trim(),
            value.en.normalize("NFC").replace(/\s+/g, " ").trim(),
            value.dv.normalize("NFC").replace(/\s+/g, " ").trim(),
          ]);
        const seen = new Set(existing.rows.map((row) => key(row.content)));
        const preview = imports.map((item) => {
          if (!item.entry)
            return { row: item.row, valid: false, reason: "format" };
          try {
            verifyReview({ ...item.entry.content, alignment: 1 }, "pair");
          } catch (error) {
            if (!(error instanceof CorpusError)) throw error;
            return { row: item.row, valid: false, reason: "text" };
          }
          const fingerprint = key(item.entry.content);
          const duplicate = seen.has(fingerprint);
          seen.add(fingerprint);
          return {
            row: item.row,
            valid: !duplicate,
            ...(duplicate ? { reason: "duplicate" } : {}),
          };
        });
        if (input.commit) {
          if (preview.some((row) => !row.valid))
            throw new CorpusError(422, "CORPUS_IMPORT_INVALID_ROWS");
          const count = await access.db.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM corpus_entries WHERE workspace_id=$1",
            [access.wid],
          );
          if (Number(count.rows[0]?.count) + imports.length > 1000)
            throw new CorpusError(409, "CORPUS_LIMIT");
          for (const item of imports) await newEntry(access, item.entry!);
        }
        return { rows: preview, imported: input.commit ? imports.length : 0 };
      }),
    );
    routes.get(`${base}/snapshots`, (request) =>
      transaction(request, async (access) => {
        requireDatasetAccess(access);
        const result = await access.db.query(
          "SELECT id,sha256,created_at,invalidated_at FROM corpus_snapshots WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 25",
          [access.wid],
        );
        return result.rows;
      }),
    );
    routes.post(`${base}/snapshots`, async (request) => {
      if (freezing) throw new CorpusError(409, "CORPUS_FREEZE_BUSY");
      const captured = (await transaction(
        request,
        async (access) => {
          requireDatasetAccess(access);
          const result = await access.db.query<ExportRow>(exportRows, [
            access.wid,
            access.personal,
          ]);
          if (!result.rows.length || result.rows.length > 1000)
            throw new CorpusError(
              422,
              access.personal
                ? "CORPUS_EXPERIMENT_REQUIREMENTS"
                : "CORPUS_FREEZE_REQUIREMENTS",
            );
          return { rows: result.rows, personal: access.personal };
        },
        false,
      )) as { rows: ExportRow[]; personal: boolean };
      if (freezing) throw new CorpusError(409, "CORPUS_FREEZE_BUSY");
      freezing = true;
      try {
        let frozen: Awaited<ReturnType<typeof freezeCorpus>>;
        try {
          frozen = await freeze(captured.rows, captured.personal);
        } catch {
          throw new CorpusError(
            422,
            captured.personal
              ? "CORPUS_EXPERIMENT_REQUIREMENTS"
              : "CORPUS_FREEZE_REQUIREMENTS",
          );
        }
        return await transaction(request, async (access) => {
          requireDatasetAccess(access);
          const current = await access.db.query<ExportRow>(exportRows, [
            access.wid,
            access.personal,
          ]);
          if (
            captured.personal !== access.personal ||
            corpusDigest(JSON.stringify(current.rows)) !==
              corpusDigest(JSON.stringify(captured.rows))
          )
            throw conflict();
          const count = await access.db.query(
            "SELECT 1 FROM corpus_snapshots WHERE workspace_id=$1 OFFSET 24 LIMIT 1",
            [access.wid],
          );
          if (count.rowCount) throw new CorpusError(409, "CORPUS_LIMIT");
          const result = await access.db.query<{ id: string }>(
            `INSERT INTO corpus_snapshots (workspace_id,creator_id,sha256,payload) VALUES ($1,$2,$3,$4) RETURNING id`,
            [access.wid, access.user, frozen.sha256, frozen.payload],
          );
          const id = result.rows[0]!.id;
          await audit(access, "snapshot_frozen", id, { sha256: frozen.sha256 });
          return { id, sha256: frozen.sha256 };
        });
      } finally {
        freezing = false;
      }
    });
    routes.get(`${base}/snapshots/:id`, async (request, reply) => {
      const value = (await transaction(
        request,
        async (access) => {
          requireDatasetAccess(access);
          const result = await access.db.query<{
            payload: string;
            sha256: string;
          }>(
            "SELECT payload,sha256 FROM corpus_snapshots WHERE workspace_id=$1 AND id=$2 AND invalidated_at IS NULL",
            [access.wid, access.id],
          );
          const found = result.rows[0];
          if (!found) throw missing();
          await audit(access, "snapshot_downloaded", access.id!, {
            sha256: found.sha256,
          });
          return { payload: found.payload, personal: access.personal };
        },
        true,
      )) as { payload: string; personal: boolean };
      return reply
        .type("application/json")
        .header(
          "Content-Disposition",
          value.personal
            ? 'attachment; filename="personal-experiment.json"'
            : 'attachment; filename="corpus-snapshot.json"',
        )
        .send(value.payload);
    });
  });
}
