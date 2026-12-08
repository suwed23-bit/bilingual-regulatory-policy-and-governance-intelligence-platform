import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import {
  translationDraftSchema,
  translationLanguageSchema,
} from "../../../packages/contracts/src/index.js";
import { jobKey } from "./translation-worker.js";

const paramsSchema = z.object({
  workspaceId: z.uuid(),
  documentId: z.uuid(),
  version: z.coerce.number().int().positive().max(2_147_483_647),
  anchor: z.coerce.number().int().positive().max(5000),
  source: translationLanguageSchema,
});
const editSchema = z.strictObject({
  revision: z.number().int().positive().max(2_147_483_646),
  text: z.string().trim().min(1).max(8000),
  reviewed: z.boolean(),
});
const writeRoles = "('owner', 'admin', 'editor', 'reviewer')";
const reviewRoles = "('owner', 'admin', 'reviewer')";
const keyPredicate = jobKey + " = ($2, $3, $4, $5, $6)";
const eligible = `
  SELECT m.role, a->>'text' AS source_text
  FROM documents d JOIN memberships m ON m.workspace_id = d.workspace_id
  JOIN ingestion_jobs i ON (i.workspace_id, i.document_id) = (d.workspace_id, d.id)
  CROSS JOIN LATERAL jsonb_array_elements(i.anchors) a
  WHERE m.user_id = $1 AND d.workspace_id = $2 AND d.id = $3 AND m.status = 'active'
  AND i.version_sequence = $4 AND (a->>'number')::int = $5 AND i.status = 'ready'
  AND NOT COALESCE((to_jsonb(d)->>'legal_only')::boolean, false)
  AND (d.visibility = 'workspace' OR EXISTS (
    SELECT 1 FROM document_acl acl WHERE (acl.workspace_id, acl.document_id, acl.user_id) = ($2, $3, $1)
  ))`;

export function registerTranslation(
  app: FastifyInstance,
  db: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  origin: string,
  enabled: boolean,
) {
  const base = "/api/v1/workspaces/:workspaceId/documents";
  void app.register(async (routes) => {
    routes.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    routes.get(`${base}/translation`, async (request, reply) => {
      const user = await principal(request);
      if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
      const workspace = z
        .uuid()
        .safeParse((request.params as { workspaceId: string }).workspaceId);
      if (!workspace.success)
        return reply.code(404).send({ code: "NOT_FOUND" });
      const result = await db.query(
        "SELECT 1 FROM memberships WHERE user_id=$1 AND workspace_id=$2 AND status='active'",
        [user, workspace.data],
      );
      if (!result.rowCount) return reply.code(404).send({ code: "NOT_FOUND" });
      return { enabled };
    });
    if (!enabled) return;
    const path = `${base}/:documentId/translation/:version/:anchor/:source`;
    routes.route({
      method: ["GET", "POST", "PATCH"],
      url: path,
      bodyLimit: 48_000,
      async handler(request, reply) {
        const user = await principal(request);
        if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
        const params = paramsSchema.safeParse(request.params);
        if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
        if (request.method !== "GET" && request.headers.origin !== origin)
          return reply.code(403).send({ code: "FORBIDDEN" });
        const { workspaceId, documentId, version, anchor, source } =
          params.data;
        const values = [user, workspaceId, documentId, version, anchor, source];
        if (request.method === "GET") {
          const {
            rows: [row],
          } = await db.query(
            `
            SELECT j.status, j.revision, r.text, j.model, COALESCE(r.reviewed, false) AS reviewed
            FROM translation_jobs j
            LEFT JOIN translation_revisions r USING (workspace_id, document_id, version_sequence, anchor_number, source_language, revision)
            WHERE (j.workspace_id,j.document_id,j.version_sequence,j.anchor_number,j.source_language) = ($2,$3,$4,$5,$6)
              AND EXISTS (${eligible})`,
            values,
          );
          if (row) return translationDraftSchema.parse(row);
          const access = await db.query(eligible, values.slice(0, 5));
          return access.rowCount
            ? reply.code(204).send()
            : reply.code(404).send({ code: "NOT_FOUND" });
        }
        if (request.method === "POST") {
          const result = await db.query(
            `
            INSERT INTO translation_jobs ${jobKey.slice(0, -1)}, requested_by)
            SELECT $2, $3, $4, $5, $6, $1 FROM (${eligible}) a
            WHERE role IN ${writeRoles} AND length(btrim(source_text)) BETWEEN 1 AND 2000
            ON CONFLICT DO NOTHING`,
            values,
          );
          if (result.rowCount)
            return reply.code(202).send({ status: "queued" });
          const existing = await db.query(
            `
            SELECT status FROM translation_jobs
            WHERE ${keyPredicate} AND EXISTS (${eligible})`,
            values,
          );
          if (existing.rows[0]) return reply.code(200).send(existing.rows[0]);
          return reply.code(404).send({ code: "NOT_FOUND_OR_INELIGIBLE" });
        }
        const edit = editSchema.safeParse(request.body);
        if (!edit.success)
          return reply.code(400).send({ code: "INVALID_DRAFT" });
        const { revision, text, reviewed } = edit.data;
        const result = await db.query(
          `
          WITH updated AS (
            UPDATE translation_jobs SET revision = revision + 1
            WHERE ${keyPredicate} AND status = 'ready' AND revision = $7
            AND EXISTS (SELECT 1 FROM (${eligible}) a
              WHERE role IN ${reviewed ? reviewRoles : writeRoles})
            RETURNING workspace_id, document_id, version_sequence, anchor_number, source_language, revision
          )
          INSERT INTO translation_revisions ${jobKey.slice(0, -1)}, revision, text, actor_id, reviewed)
          SELECT workspace_id, document_id, version_sequence, anchor_number, source_language, revision,
            $8, $1, $9 FROM updated RETURNING revision`,
          [...values, revision, text, reviewed],
        );
        if (result.rowCount) return result.rows[0];
        const access = await db.query(
          `SELECT role FROM (${eligible}) a WHERE role IN ${reviewed ? reviewRoles : writeRoles}`,
          [user, workspaceId, documentId, version, anchor],
        );
        return access.rowCount
          ? reply.code(409).send({ code: "REVISION_CONFLICT" })
          : reply.code(404).send({ code: "NOT_FOUND" });
      },
    });
  });
}
