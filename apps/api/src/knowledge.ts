import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  knowledgeCategory,
  knowledgeCreate,
  knowledgeDraft,
  knowledgeUpdate,
} from "../../../packages/contracts/src/knowledge.js";

const workspaceParams = z.object({ workspaceId: z.uuid() });
const entryParams = workspaceParams.extend({ id: z.uuid() });
const listQuery = z.object({
  q: z.string().max(120).default(""),
  category: knowledgeCategory.optional(),
});
const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
function searchText(draft: z.infer<typeof knowledgeDraft>) {
  return normalize(
    [
      draft.title,
      draft.instrumentNumber,
      draft.text,
      ...draft.provisions.map(({ number }) => number),
    ].join("\n"),
  );
}
const scope = `e.workspace_id=$1 AND e.owner_id=$2 AND EXISTS (
  SELECT FROM memberships WHERE workspace_id=$1 AND user_id=$2
  AND status='active' AND role='owner'
)`;
const currentVersion = `JOIN LATERAL (
  SELECT revision,draft,search_text FROM knowledge_versions
  WHERE workspace_id=e.workspace_id AND entry_id=e.id ORDER BY revision DESC LIMIT 1
) v ON true`;

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw Object.assign(new Error("Invalid knowledge request"), {
      statusCode: 400,
    });
  }
  return result.data;
}

export function registerKnowledge(
  app: FastifyInstance,
  db: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  origin: string,
) {
  const base = "/api/v1/workspaces/:workspaceId/knowledge";
  const bodyLimit = 800000;

  app.get(`${base}/readiness`, async (request, reply) => {
    const { workspaceId } = parse(workspaceParams, request.params);
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "SIGN_IN_REQUIRED" });
    const result = await db.query(
      "SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND status='active'",
      [workspaceId, user],
    );
    if (!result.rowCount) return reply.code(404).send({ code: "NOT_FOUND" });
    const schema = await db.query<{ ready: boolean }>(
      "SELECT to_regclass('knowledge_entries') IS NOT NULL AND to_regclass('knowledge_versions') IS NOT NULL AS ready",
    );
    if (result.rows[0]?.role !== "owner")
      return { ready: false, reason: "OWNER_REQUIRED" };
    return schema.rows[0]?.ready
      ? { ready: true, reason: "READY" }
      : { ready: false, reason: "SCHEMA_UNAVAILABLE" };
  });

  app.get(base, async (request, reply) => {
    const { workspaceId } = parse(workspaceParams, request.params);
    const { q, category } = parse(listQuery, request.query);
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "SIGN_IN_REQUIRED" });
    const result = await db.query(
      `SELECT e.id,v.revision,v.draft->>'title' AS title,
       v.draft->>'category' AS category,v.draft->>'language' AS language
       FROM knowledge_entries e ${currentVersion} WHERE ${scope}
       AND ($3::text IS NULL OR v.draft->>'category'=$3)
       AND ($4='' OR strpos(v.search_text,$4)>0)
       ORDER BY e.created_at DESC,e.id LIMIT 50`,
      [workspaceId, user, category ?? null, normalize(q) || ""],
    );
    return result.rows;
  });

  app.get(`${base}/:id`, async (request, reply) => {
    const { workspaceId, id } = parse(entryParams, request.params);
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "SIGN_IN_REQUIRED" });
    const result = await db.query(
      `SELECT e.id,e.original_text AS "originalText",v.revision,v.draft
       FROM knowledge_entries e ${currentVersion} WHERE ${scope} AND e.id=$3`,
      [workspaceId, user, id],
    );
    return result.rows[0] ?? reply.code(404).send({ code: "NOT_FOUND" });
  });

  async function insertVersion(
    client: PoolClient,
    workspaceId: string,
    id: string,
    revision: number,
    draft: z.infer<typeof knowledgeDraft>,
  ) {
    await client.query(
      "INSERT INTO knowledge_versions VALUES ($1,$2,$3,$4,$5)",
      [workspaceId, id, revision, draft, searchText(draft)],
    );
  }

  app.post(base, { bodyLimit }, async (request, reply) => {
    if (request.headers.origin !== origin)
      return reply.code(403).send({ code: "ORIGIN_REQUIRED" });
    const { workspaceId } = parse(workspaceParams, request.params);
    const { draft, originalText } = parse(knowledgeCreate, request.body);
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "SIGN_IN_REQUIRED" });
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string }>(
        `INSERT INTO knowledge_entries (workspace_id,owner_id,original_text,original_hash)
         SELECT workspace_id,user_id,$3,$4 FROM memberships
         WHERE workspace_id=$1 AND user_id=$2 AND status='active' AND role='owner' RETURNING id`,
        [
          workspaceId,
          user,
          originalText,
          createHash("sha256").update(originalText).digest("hex"),
        ],
      );
      const entry = result.rows[0];
      if (!entry) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ code: "NOT_FOUND" });
      }
      await insertVersion(client, workspaceId, entry.id, 1, draft);
      await client.query("COMMIT");
      return reply.code(201).send({ id: entry.id, revision: 1 });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.put(`${base}/:id`, { bodyLimit }, async (request, reply) => {
    if (request.headers.origin !== origin)
      return reply.code(403).send({ code: "ORIGIN_REQUIRED" });
    const { workspaceId, id } = parse(entryParams, request.params);
    const { draft, expectedRevision } = parse(knowledgeUpdate, request.body);
    const user = await principal(request);
    if (!user) return reply.code(401).send({ code: "SIGN_IN_REQUIRED" });
    const revision = expectedRevision + 1;
    const result = await db.query(
      `INSERT INTO knowledge_versions (workspace_id,entry_id,revision,draft,search_text)
       SELECT e.workspace_id,e.id,$4,$5,$6 FROM knowledge_entries e
       ${currentVersion} WHERE ${scope} AND e.id=$3 AND v.revision=$4-1
       ON CONFLICT DO NOTHING RETURNING revision`,
      [workspaceId, user, id, revision, draft, searchText(draft)],
    );
    if (result.rowCount) return { id, revision };
    const access = await db.query(
      `SELECT FROM knowledge_entries e WHERE ${scope} AND e.id=$3`,
      [workspaceId, user, id],
    );
    return access.rowCount
      ? reply.code(409).send({ code: "REVISION_CONFLICT" })
      : reply.code(404).send({ code: "NOT_FOUND" });
  });
}
