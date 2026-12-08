import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  ingestionJobSchema,
  legalRightsInput,
  legalSourceInput,
  provisionChange,
} from "../../../packages/contracts/src/index.js";
import { documentAccess, serveOriginal } from "./document-access.js";
import {
  applyProvisionChange,
  normalizeLegalSearch,
  ProvisionError,
  suggestProvisions,
} from "./provisions.js";

const path = "/api/v1/workspaces/:workspaceId/legal";
const curator = `SELECT 1 FROM legal_curators c JOIN memberships m USING (workspace_id,user_id)
 WHERE c.workspace_id=$1 AND c.user_id=$2 AND m.status='active'`;
const access = `${documentAccess} AND s.rights='permitted'
 AND EXISTS (SELECT 1 FROM legal_curators c WHERE (c.workspace_id,c.user_id)=(d.workspace_id,$1))`;
const joins = `FROM legal_instruments i JOIN documents d ON
 (i.workspace_id,i.document_id)=(d.workspace_id,d.id)
 JOIN legal_sources s ON (i.workspace_id,i.source_id)=(s.workspace_id,s.id)`;
const ids = z.object({
  workspaceId: z.uuid(),
  sourceId: z.uuid().optional(),
  documentId: z.uuid().optional(),
  provisionId: z.uuid().optional(),
  sequence: z.coerce.number().int().positive().max(2147483647).optional(),
  revision: z.coerce.number().int().positive().max(2147483647).optional(),
});
const paging = z.object({
  after: z.uuid().optional(),
  q: z.string().trim().min(1).max(120).optional(),
});
const notFound = () => new ProvisionError(404, "NOT_FOUND");
function input<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ProvisionError(400, "INVALID_INPUT");
  return parsed.data;
}
async function event(
  db: PoolClient,
  workspace: string,
  source: string,
  actor: string,
  action: string,
  detail: object,
) {
  await db.query(
    "INSERT INTO legal_events (workspace_id,source_id,actor_id,action,detail) VALUES ($1,$2,$3,$4,$5)",
    [workspace, source, actor, action, detail],
  );
}

export const legalImport = {
  path: `${path}/sources/:sourceId/import`,
  async allowed(
    db: Pool | PoolClient,
    workspace: string,
    user: string,
    source: string,
  ) {
    const result = await db.query(
      `SELECT 1 FROM legal_sources s WHERE (s.workspace_id,s.id)=($1,$3) AND s.rights='permitted'
       AND EXISTS (${curator})`,
      [workspace, user, source],
    );
    return !!result.rowCount;
  },
  async matches(
    db: PoolClient,
    workspace: string,
    source: string,
    document: string,
  ) {
    const result = await db.query(
      "SELECT 1 FROM legal_instruments WHERE (workspace_id,source_id,document_id)=($1,$2,$3)",
      [workspace, source, document],
    );
    return !!result.rowCount;
  },
  async attach(
    db: PoolClient,
    workspace: string,
    user: string,
    source: string,
    document: string,
  ) {
    const inserted = await db.query(
      "INSERT INTO legal_instruments (workspace_id,source_id,document_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
      [workspace, source, document],
    );
    if (!inserted.rowCount)
      throw Object.assign(new Error("Source already imported"), {
        statusCode: 409,
      });
    await db.query(
      "UPDATE documents SET legal_only=true WHERE (workspace_id,id)=($1,$2)",
      [workspace, document],
    );
    await event(db, workspace, source, user, "import_queued", { document });
  },
};

export function registerLegalLibrary(
  app: FastifyInstance,
  pool: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  origin: string,
  root: string,
) {
  async function session(request: FastifyRequest) {
    if (request.method !== "GET" && request.headers.origin !== origin)
      throw new ProvisionError(403, "FORBIDDEN");
    const user = await principal(request);
    if (!user) throw new ProvisionError(401, "UNAUTHENTICATED");
    const params = input(ids, request.params);
    const result = await pool.query(curator, [params.workspaceId, user]);
    if (!result.rowCount) throw notFound();
    return { user, ...params };
  }
  async function write<T>(
    request: FastifyRequest,
    fn: (
      db: PoolClient,
      context: Awaited<ReturnType<typeof session>>,
    ) => Promise<T>,
  ) {
    const context = await session(request);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        context.workspaceId,
      ]);
      if (
        !(await db.query(curator, [context.workspaceId, context.user])).rowCount
      )
        throw notFound();
      const result = await fn(db, context);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      db.release();
    }
  }

  void app.register(async (routes) => {
    routes.setErrorHandler((error, request, reply) => {
      if (error instanceof ProvisionError)
        return reply.code(error.status).send({ code: error.code });
      request.log.error("Legal library request failed");
      return reply.code(500).send({ code: "LEGAL_ERROR" });
    });
    routes.get(`${path}/sources`, async (request) => {
      const { workspaceId, user } = await session(request);
      const { after } = input(paging, request.query);
      const result = await pool.query(
        `SELECT s.id,s.metadata,s.rights,s.revision,i.document_id
         FROM legal_sources s LEFT JOIN legal_instruments i ON (s.workspace_id,s.id)=(i.workspace_id,i.source_id)
         WHERE s.workspace_id=$1 AND EXISTS (${curator})
           AND ($3::uuid IS NULL OR s.id>$3) ORDER BY s.id LIMIT 26`,
        [workspaceId, user, after ?? null],
      );
      return {
        items: result.rows.slice(0, 25),
        next: result.rows[25] ? result.rows[24].id : null,
      };
    });
    routes.post(`${path}/sources`, (request) =>
      write(request, async (db, { workspaceId, user }) => {
        const metadata = input(legalSourceInput, request.body);
        if (
          (!metadata.synthetic && !metadata.url) ||
          (metadata.synthetic && metadata.verified)
        )
          throw new ProvisionError(400, "INVALID_SOURCE_METADATA");
        const quota = await db.query(
          "SELECT 1 FROM legal_sources WHERE workspace_id=$1 OFFSET 99 LIMIT 1",
          [workspaceId],
        );
        if (quota.rowCount) throw new ProvisionError(409, "SOURCE_LIMIT");
        const result = await db.query<{ id: string }>(
          "INSERT INTO legal_sources (workspace_id,metadata,search_text) VALUES ($1,$2,$3) RETURNING id",
          [
            workspaceId,
            metadata,
            normalizeLegalSearch(metadata.title + " " + metadata.number),
          ],
        );
        const id = result.rows[0]!.id;
        await event(db, workspaceId, id, user, "source_registered", {});
        return { id };
      }),
    );
    routes.post(`${path}/sources/:sourceId/rights`, (request) =>
      write(request, async (db, { workspaceId, sourceId, user }) => {
        const decision = input(legalRightsInput, request.body);
        const result = await db.query(
          `UPDATE legal_sources SET rights=$4,revision=revision+1,original_export=$5 WHERE (workspace_id,id,revision)=($1,$2,$3)
         AND CASE WHEN $4='revoked' THEN rights='permitted' ELSE rights IN ('pending','denied') END`,
          [
            workspaceId,
            sourceId,
            decision.revision,
            decision.decision,
            decision.decision === "permitted" && decision.export,
          ],
        );
        if (!result.rowCount) throw new ProvisionError(409, "STALE_SOURCE");
        await event(
          db,
          workspaceId,
          sourceId!,
          user,
          "rights_decision",
          decision,
        );
        return { ok: true };
      }),
    );
    routes.get(`${path}/instruments`, async (request) => {
      const { workspaceId, user } = await session(request);
      const { q, after } = input(paging, request.query);
      const result = await pool.query(
        `SELECT i.document_id,s.metadata,j.status,j.version_sequence AS sequence,s.original_export
         ${joins} JOIN ingestion_jobs j ON (j.workspace_id,j.document_id)=(i.workspace_id,i.document_id)
         ${access} AND ($4::uuid IS NULL OR i.document_id>$4)
         AND ($3::text IS NULL OR strpos(s.search_text,$3)>0)
         ORDER BY i.document_id LIMIT 26`,
        [user, workspaceId, q ? normalizeLegalSearch(q) : null, after ?? null],
      );
      return {
        items: result.rows.slice(0, 25),
        next: result.rows[25] ? result.rows[24].document_id : null,
      };
    });
    routes.get(`${path}/instruments/:documentId`, async (request) => {
      const { workspaceId, documentId, user } = await session(request);
      const result = await pool.query(
        `SELECT i.document_id,s.metadata,j.status,j.version_sequence AS sequence,s.original_export
         ${joins} JOIN ingestion_jobs j ON (j.workspace_id,j.document_id)=(i.workspace_id,i.document_id)
         ${access} AND d.id=$3`,
        [user, workspaceId, documentId],
      );
      if (!result.rows[0]) throw notFound();
      return result.rows[0];
    });
    routes.get(
      `${path}/instruments/:documentId/versions/:sequence`,
      async (request) => {
        const { workspaceId, documentId, sequence, user } =
          await session(request);
        const result = await pool.query(
          `SELECT s.metadata,v.sha256,j.anchors,j.status,s.original_export
         ${joins} JOIN document_versions v ON (v.workspace_id,v.document_id)=(i.workspace_id,i.document_id)
         JOIN ingestion_jobs j ON (j.workspace_id,j.document_id,j.version_sequence)=(v.workspace_id,v.document_id,v.sequence)
         ${access} AND (v.document_id,v.sequence)=($3,$4)`,
          [user, workspaceId, documentId, sequence],
        );
        const item = result.rows[0];
        if (!item) throw notFound();
        const extraction = ingestionJobSchema.parse({
          documentId,
          status: item.status,
          version: sequence,
          anchors: item.anchors,
        });
        const tree = await pool.query(
          `SELECT p.id,p.current_revision AS revision,v.number,v.kind,v.parent_id,v.parent_revision,v.sort_order,v.state
         ${joins} JOIN provisions p ON (p.workspace_id,p.document_id)=(i.workspace_id,i.document_id)
         JOIN provision_versions v ON (v.workspace_id,v.document_id,v.provision_id,v.revision)=(p.workspace_id,p.document_id,p.id,p.current_revision)
         ${access} AND d.id=$3 AND v.document_sequence=$4 AND v.state<>'superseded'
         ORDER BY v.sort_order,p.id LIMIT 2000`,
          [user, workspaceId, documentId, sequence],
        );
        return {
          metadata: item.metadata,
          sha256: item.sha256,
          original_export: item.original_export,
          status: item.status,
          anchors: extraction.anchors,
          suggestions: suggestProvisions(extraction.anchors ?? []),
          tree: tree.rows,
        };
      },
    );
    routes.get(
      `${path}/instruments/:documentId/versions/:sequence/original`,
      async (request, reply) => {
        const { workspaceId, documentId, sequence, user } =
          await session(request);
        const result = await pool.query<{
          object_key: string;
          byte_size: number;
        }>(
          `SELECT v.object_key,v.byte_size ${joins}
         JOIN document_versions v ON (v.workspace_id,v.document_id)=(i.workspace_id,i.document_id)
         ${access} AND (v.document_id,v.sequence)=($3,$4) AND s.original_export`,
          [user, workspaceId, documentId, sequence],
        );
        if (!result.rows[0]) throw notFound();
        return serveOriginal(root, result.rows[0], reply);
      },
    );
    routes.get(`${path}/search`, async (request) => {
      const { workspaceId, user } = await session(request);
      const { q, after } = input(paging, request.query);
      if (!q) return { items: [], next: null };
      const result = await pool.query(
        `SELECT v.provision_id,v.revision,v.document_sequence,d.id AS document_id,
         v.number,s.metadata->>'title' AS title,left(COALESCE(v.corrected_text,v.source_text),280) AS excerpt
         ${joins} JOIN provisions p ON (p.workspace_id,p.document_id)=(i.workspace_id,i.document_id)
         JOIN provision_versions v ON (v.workspace_id,v.document_id,v.provision_id,v.revision)=(p.workspace_id,p.document_id,p.id,p.current_revision)
         ${access} AND v.state='reviewed' AND ($4::uuid IS NULL OR p.id>$4)
          AND (strpos(v.search_text,$3)>0 OR strpos(lower(v.number),$3)>0 OR
             strpos(s.search_text,$3)>0)
         ORDER BY p.id LIMIT 26`,
        [user, workspaceId, normalizeLegalSearch(q), after ?? null],
      );
      return {
        items: result.rows.slice(0, 25),
        next: result.rows[25] ? result.rows[24].provision_id : null,
      };
    });
    routes.get(
      `${path}/instruments/:documentId/provision-versions/:provisionId/:revision`,
      async (request) => {
        const { workspaceId, documentId, provisionId, revision, user } =
          await session(request);
        const result = await pool.query(
          `SELECT v.document_sequence,v.provision_id,v.revision,v.number,v.kind,v.sort_order,
          v.parent_id,v.parent_revision,v.state,v.spans,v.source_text,v.corrected_text,s.metadata,p.current_revision,
          (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',l.after_id,'revision',l.after_revision,'action',l.action)
            ORDER BY l.after_revision,l.after_id),'[]')
           FROM provision_lineage l WHERE (l.workspace_id,l.document_id,l.before_id,l.before_revision)
             =(v.workspace_id,v.document_id,v.provision_id,v.revision)) AS successors
         ${joins} JOIN provisions p ON (p.workspace_id,p.document_id)=(i.workspace_id,i.document_id)
         JOIN provision_versions v ON (v.workspace_id,v.document_id,v.provision_id)=(p.workspace_id,p.document_id,p.id)
         ${access} AND (d.id,v.provision_id,v.revision)=($3,$4,$5)`,
          [user, workspaceId, documentId, provisionId, revision],
        );
        if (!result.rows[0]) throw notFound();
        return result.rows[0];
      },
    );
    routes.post(
      `${path}/instruments/:documentId/versions/:sequence/provisions/revisions`,
      { bodyLimit: 262144 },
      (request) =>
        write(
          request,
          async (db, { workspaceId, documentId, sequence, user }) => {
            const change = input(provisionChange, request.body);
            const result = await db.query(
              `SELECT s.id AS source,j.anchors FROM ingestion_jobs j JOIN legal_instruments i
           ON (i.workspace_id,i.document_id)=(j.workspace_id,j.document_id)
           JOIN documents d ON (d.workspace_id,d.id)=(i.workspace_id,i.document_id)
           JOIN legal_sources s ON (s.workspace_id,s.id)=(i.workspace_id,i.source_id)
           ${access} AND d.id=$3 AND j.version_sequence=$4 AND j.status='ready'`,
              [user, workspaceId, documentId, sequence],
            );
            const row = result.rows[0];
            if (!row) throw notFound();
            const extraction = ingestionJobSchema.parse({
              documentId,
              status: "ready",
              version: sequence,
              anchors: row.anchors,
            });
            const revisions = await applyProvisionChange(
              db,
              workspaceId,
              documentId!,
              sequence!,
              user,
              extraction.anchors ?? [],
              change,
            );
            await event(
              db,
              workspaceId,
              row.source,
              user,
              "provisions_changed",
              { action: change.action, revisions },
            );
            return { revisions };
          },
        ),
    );
  });
}
