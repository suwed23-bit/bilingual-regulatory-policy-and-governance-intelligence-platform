import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { registerIngestion } from "./ingestion.js";
import {
  privateDocumentListSchema,
  privateDocumentSchema,
} from "../../../packages/contracts/src/index.js";

const workspaceParams = z.object({ workspaceId: z.uuid() });
const documentParams = workspaceParams.extend({ documentId: z.uuid() });
const pagination = z
  .object({
    after: z.uuid().optional(),
    order: z.enum(["id", "recent"]).default("id"),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine((query) => query.order === "id" || !query.after);

const columns = `d.id, d.title_en AS "titleEn", d.title_dv AS "titleDv",
  d.visibility, d.owner_id AS "ownerId", d.creator_id AS "creatorId",
  d.created_at AS "createdAt", v.sequence, v.byte_size, v.sha256,
  v.created_at AS version_created_at`;
const latestVersion = `LEFT JOIN LATERAL (
  SELECT * FROM document_versions
  WHERE workspace_id = d.workspace_id AND document_id = d.id
  ORDER BY sequence DESC LIMIT 1
) v ON true`;
const authorized = `WHERE d.workspace_id = $2 AND EXISTS (
  SELECT 1 FROM memberships m WHERE m.user_id = $1
  AND m.workspace_id = d.workspace_id AND m.status = 'active'
) AND (d.visibility = 'workspace' OR EXISTS (
  SELECT 1 FROM document_acl a WHERE a.workspace_id = d.workspace_id
  AND a.document_id = d.id AND a.user_id = $1
))`;

interface DocumentRow {
  id: string;
  titleEn: string;
  titleDv: string;
  visibility: string;
  ownerId: string;
  creatorId: string;
  createdAt: Date;
  sequence: number | null;
  byte_size: number | null;
  sha256: string | null;
  version_created_at: Date | null;
}

function metadata(row: DocumentRow) {
  const { sequence, byte_size, sha256, version_created_at, ...document } = row;
  return {
    ...document,
    createdAt: document.createdAt.toISOString(),
    version:
      sequence === null
        ? null
        : {
            sequence,
            byteSize: byte_size,
            sha256,
            createdAt: version_created_at?.toISOString(),
          },
  };
}

export function registerDocuments(
  app: FastifyInstance,
  db: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  root: string,
  ingestionOrigin?: string,
) {
  const base = "/api/v1/workspaces/:workspaceId/documents";
  app.register(async (routes) => {
    routes.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    if (ingestionOrigin) {
      await registerIngestion(
        routes,
        db,
        principal,
        root,
        ingestionOrigin,
        base,
        authorized,
      );
    }
    routes.get(base, async (request, reply) => {
      const user = await principal(request);
      if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
      const params = workspaceParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
      const query = pagination.safeParse(request.query);
      if (!query.success)
        return reply.code(400).send({ code: "INVALID_QUERY" });
      const result = await db.query<DocumentRow>(
        `SELECT ${columns} FROM documents d ${latestVersion} ${authorized}
         AND ($3::uuid IS NULL OR d.id > $3)
         ORDER BY ${query.data.order === "recent" ? "d.created_at DESC, d.id" : "d.id"} LIMIT $4`,
        [
          user,
          params.data.workspaceId,
          query.data.after ?? null,
          query.data.limit,
        ],
      );
      return privateDocumentListSchema.parse(result.rows.map(metadata));
    });

    routes.get(`${base}/:documentId`, async (request, reply) => {
      const user = await principal(request);
      if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
      const { workspaceId, documentId } = params.data;
      const {
        rows: [row],
      } = await db.query<DocumentRow>(
        `SELECT ${columns} FROM documents d ${latestVersion} ${authorized} AND d.id = $3`,
        [user, workspaceId, documentId],
      );
      if (!row) return reply.code(404).send({ code: "NOT_FOUND" });
      return privateDocumentSchema.parse(metadata(row));
    });

    routes.get(`${base}/:documentId/download`, async (request, reply) => {
      const user = await principal(request);
      if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
      const { workspaceId, documentId } = params.data;
      const {
        rows: [version],
      } = await db.query<{ object_key: string; byte_size: number }>(
        `SELECT v.object_key, v.byte_size FROM documents d ${latestVersion} ${authorized} AND d.id = $3`,
        [user, workspaceId, documentId],
      );
      if (!version) return reply.code(404).send({ code: "NOT_FOUND" });
      const key = z.uuid().safeParse(version.object_key);
      if (!key.success) return reply.code(404).send({ code: "NOT_FOUND" });

      const file = await open(
        join(root, key.data),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      ).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" || error.code === "ELOOP") return undefined;
        throw error;
      });
      if (!file) return reply.code(404).send({ code: "NOT_FOUND" });
      try {
        const stats = await file.stat();
        if (!stats.isFile() || stats.size !== version.byte_size) {
          await file.close();
          return reply.code(404).send({ code: "NOT_FOUND" });
        }
        return reply
          .type("application/octet-stream")
          .header("Content-Disposition", 'attachment; filename="document.bin"')
          .header("X-Content-Type-Options", "nosniff")
          .header("Content-Length", stats.size)
          .send(file.createReadStream());
      } catch (error) {
        await file.close();
        throw error;
      }
    });
  });
}
