import { createHash, randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import multipart from "@fastify/multipart";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { ingestionJobSchema } from "../../../packages/contracts/src/index.js";
import { quarantinePath, removeQuarantine } from "./ingestion-worker.js";

const maxBytes = 5 * 1024 * 1024;
const workspaceSchema = z.object({ workspaceId: z.uuid() });
const documentSchema = workspaceSchema.extend({ documentId: z.uuid() });
interface LegalImport {
  path: string;
  allowed: (
    db: Pool | PoolClient,
    workspace: string,
    user: string,
    source: string,
  ) => Promise<boolean>;
  attach: (
    db: PoolClient,
    workspace: string,
    user: string,
    source: string,
    document: string,
  ) => Promise<void>;
  matches: (
    db: PoolClient,
    workspace: string,
    source: string,
    document: string,
  ) => Promise<boolean>;
}
const legalParams = workspaceSchema.extend({ sourceId: z.uuid() });
const writers = `status = 'active' AND role IN ('owner', 'admin', 'editor')`;

export async function registerIngestion(
  app: FastifyInstance,
  db: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  root: string,
  origin: string,
  base: string,
  authorized: string,
  legal?: LegalImport,
) {
  await app.register(multipart, {
    limits: { fileSize: maxBytes + 1, files: 1, fields: 1, parts: 2 },
  });

  let activeUploads = 0;

  app.get(`${base}/ingestion`, async (request, reply) => {
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
    return { enabled: true };
  });

  const upload = async (
    request: FastifyRequest,
    reply: FastifyReply,
    source?: string,
  ) => {
    if (request.headers.origin !== origin)
      return reply.code(403).send({ code: "FORBIDDEN" });
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
    const params = workspaceSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
    const { workspaceId } = params.data;
    const key = z.uuid().safeParse(request.headers["idempotency-key"]);
    if (!key.success) return reply.code(400).send({ code: "INVALID_KEY" });
    const permission = await db.query(
      `
      SELECT 1 FROM memberships WHERE workspace_id = $1 AND user_id = $2 AND ${writers}`,
      [workspaceId, user],
    );
    if (
      !permission.rowCount ||
      (source && !(await legal!.allowed(db, workspaceId, user, source)))
    )
      return reply.code(403).send({ code: "FORBIDDEN" });

    if (activeUploads >= 4)
      return reply.code(429).send({ code: "UPLOAD_BUSY" });
    activeUploads++;
    const objectKey = randomUUID();
    const path = quarantinePath(root, objectKey);
    let keep = false;
    let created = false;
    try {
      if (!request.isMultipart())
        return reply.code(415).send({ code: "UNSUPPORTED_FORMAT" });
      let media: "pdf" | "text" | undefined;
      let size = 0;
      let prefix = Buffer.alloc(0);
      let title = "";
      const hash = createHash("sha256");
      for await (const part of request.parts()) {
        if (part.type !== "file" || part.fieldname !== "file" || created) {
          if (part.type === "file") part.file.resume();
          return reply.code(400).send({ code: "INVALID_UPLOAD" });
        }
        const name = part.filename.split(/[\\/]/u).at(-1)?.trim() ?? "";
        media = /\.pdf$/iu.test(name)
          ? "pdf"
          : /\.txt$/iu.test(name)
            ? "text"
            : undefined;
        if (!media) {
          part.file.resume();
          return reply.code(415).send({ code: "UNSUPPORTED_FORMAT" });
        }
        title = name.slice(0, 240);
        const file = await open(path, "wx", 0o600);
        created = true;
        await pipeline(
          part.file,
          new Transform({
            transform(chunk: Buffer, _encoding, done) {
              size += chunk.length;
              hash.update(chunk);
              if (prefix.length < 5)
                prefix = Buffer.concat([
                  prefix,
                  chunk.subarray(0, 5 - prefix.length),
                ]);
              done(null, chunk);
            },
          }),
          file.createWriteStream(),
        );
        if (part.file.truncated || size > maxBytes) {
          return reply.code(413).send({ code: "FILE_TOO_LARGE" });
        }
      }
      if (
        !media ||
        !size ||
        (media === "pdf") !== (prefix.toString("ascii") === "%PDF-")
      ) {
        return reply.code(415).send({ code: "UNSUPPORTED_FORMAT" });
      }
      const digest = hash.digest("hex");
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [workspaceId],
        );
        const active = await client.query(
          `
          SELECT 1 FROM memberships WHERE workspace_id = $1 AND user_id = $2 AND ${writers}`,
          [workspaceId, user],
        );
        if (
          !active.rowCount ||
          (source && !(await legal!.allowed(client, workspaceId, user, source)))
        ) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ code: "FORBIDDEN" });
        }
        const {
          rows: [prior],
        } = await client.query<{
          document_id: string;
          sha256: string;
          media: string;
          title_en: string;
          allowed: boolean;
          legal_only: boolean;
        }>(
          `
          SELECT j.document_id, j.sha256, j.media, d.title_en,
          COALESCE((to_jsonb(d)->>'legal_only')::boolean, false) AS legal_only,
          EXISTS (SELECT 1 FROM document_acl a WHERE a.workspace_id = j.workspace_id
            AND a.document_id = j.document_id AND a.user_id = j.uploader_id) AS allowed
          FROM ingestion_jobs j
          JOIN documents d ON d.workspace_id = j.workspace_id AND d.id = j.document_id
          WHERE j.workspace_id = $1 AND j.uploader_id = $2 AND j.request_key = $3`,
          [workspaceId, user, key.data],
        );
        if (prior) {
          const scopeMatches =
            prior.legal_only === Boolean(source) &&
            (!source ||
              (await legal!.matches(
                client,
                workspaceId,
                source,
                prior.document_id,
              )));
          await client.query("ROLLBACK");
          if (!prior.allowed || !scopeMatches)
            return reply.code(404).send({ code: "NOT_FOUND" });
          if (
            prior.sha256 !== digest ||
            prior.media !== media ||
            prior.title_en !== title
          ) {
            return reply.code(409).send({ code: "KEY_REUSED" });
          }
          return reply.code(202).send({ documentId: prior.document_id });
        }
        const {
          rows: [quota],
        } = await client.query<{ count: number }>(
          `
          SELECT count(*)::int AS count FROM ingestion_jobs WHERE workspace_id = $1`,
          [workspaceId],
        );
        if (!quota || quota.count >= 50) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ code: "WORKSPACE_LIMIT" });
        }
        const id = randomUUID();
        await client.query(
          `
          INSERT INTO documents (workspace_id,id,title_en,title_dv,visibility,owner_id,creator_id)
          VALUES ($1,$2,$3,$3,'restricted',$4,$4)`,
          [workspaceId, id, title, user],
        );
        await client.query("INSERT INTO document_acl VALUES ($1,$2,$3)", [
          workspaceId,
          id,
          user,
        ]);
        await client.query(
          `
          INSERT INTO ingestion_jobs (workspace_id,document_id,uploader_id,request_key,object_key,sha256,byte_size,media)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [workspaceId, id, user, key.data, objectKey, digest, size, media],
        );
        if (source) await legal!.attach(client, workspaceId, user, source, id);
        // A disconnected COMMIT can have succeeded. Retain the file for recovery.
        keep = true;
        await client.query("COMMIT");
        return reply.code(202).send({ documentId: id });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    } finally {
      activeUploads--;
      if (created && !keep) await removeQuarantine(path);
    }
  };
  app.post(base, (request, reply) => upload(request, reply));
  if (legal)
    app.post(legal.path, (request, reply) => {
      const result = legalParams.safeParse(request.params);
      if (!result.success) return reply.code(404).send({ code: "NOT_FOUND" });
      return upload(request, reply, result.data.sourceId);
    });

  app.get(`${base}/:documentId/ingestion`, async (request, reply) => {
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "UNAUTHENTICATED" });
    const params = documentSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ code: "NOT_FOUND" });
    const { workspaceId, documentId } = params.data;
    const {
      rows: [job],
    } = await db.query(
      `
      SELECT d.id AS "documentId", j.status, j.version_sequence AS version, j.anchors
      FROM documents d JOIN ingestion_jobs j ON j.workspace_id = d.workspace_id
        AND j.document_id = d.id
      ${authorized} AND d.id = $3`,
      [user, workspaceId, documentId],
    );
    if (!job) return reply.code(404).send({ code: "NOT_FOUND" });
    return ingestionJobSchema.parse(job);
  });
}
