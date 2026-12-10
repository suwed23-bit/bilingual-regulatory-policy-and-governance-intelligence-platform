import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import {
  connectionChange,
  connectionCreate,
  extractedAnchorSchema,
  type SourceConnection,
} from "../../../packages/contracts/src/index.js";
import { ProvisionError } from "./provisions.js";
import {
  legalSourceAccess,
  legalSourceJoins,
  passageText,
  policySourceAccess,
} from "./source-references.js";

const path = "/api/v1/workspaces/:workspaceId/connections";
const ids = z.object({ workspaceId: z.uuid(), id: z.uuid().optional() });
const page = z.object({
  after: z.uuid().optional(),
  documentId: z.uuid().optional(),
  provisionId: z.uuid().optional(),
  connectionId: z.uuid().optional(),
});
const editor = `EXISTS (SELECT 1 FROM memberships m WHERE
 (m.workspace_id,m.user_id)=($2,$1) AND m.status='active'
 AND m.role IN ('owner','admin','editor'))
 AND EXISTS (SELECT 1 FROM legal_curators lc WHERE (lc.workspace_id,lc.user_id)=($2,$1))`;
const legalVersions = `${legalSourceJoins}
 JOIN provisions p ON (p.workspace_id,p.document_id)=(d.workspace_id,d.id)
 JOIN provision_versions v ON (v.workspace_id,v.document_id,v.provision_id)=(p.workspace_id,p.document_id,p.id)`;
const authorized = `EXISTS (SELECT 1 FROM documents d ${policySourceAccess} AND d.id=c.policy_document)
 AND EXISTS (SELECT 1 ${legalSourceJoins} ${legalSourceAccess} AND d.id=c.legal_document)`;
const journal = `INSERT INTO source_connection_events
 (workspace_id,connection_id,revision,actor,rationale,retracted)
 SELECT workspace_id,id,revision,$1,rationale,retracted FROM changed RETURNING connection_id`;
const notFound = () => new ProvisionError(404, "NOT_FOUND");

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ProvisionError(400, "INVALID_INPUT");
  return result.data;
}

export function registerConnections(
  app: FastifyInstance,
  db: Pool,
  principal: (request: FastifyRequest) => Promise<string | undefined>,
  origin: string,
) {
  async function context(request: FastifyRequest) {
    if (request.method !== "GET" && request.headers.origin !== origin)
      throw new ProvisionError(403, "FORBIDDEN");
    const user = await principal(request);
    if (!user) throw new ProvisionError(401, "UNAUTHENTICATED");
    const { workspaceId, id } = parse(ids, request.params);
    return { params: [user, workspaceId], id };
  }

  void app.register(async (routes) => {
    routes.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    routes.setErrorHandler((error, request, reply) => {
      if (error instanceof ProvisionError)
        return reply.code(error.status).send({ code: error.code });
      if ((error as { code?: string }).code === "23505")
        return reply.code(409).send({ code: "CONNECTION_EXISTS" });
      request.log.error("Connection request failed");
      return reply.code(500).send({ code: "CONNECTION_ERROR" });
    });
    routes.get(path, async (request) => {
      const { params } = await context(request);
      const { after, documentId, provisionId, connectionId } = parse(
        page,
        request.query,
      );
      const result = await db.query<SourceConnection>(
        `SELECT c.id,c.revision,c.relation,c.rationale,c.passage,
          pd.title_en AS "policyTitle",s.metadata->>'title' AS "legalTitle",
          v.number AS "legalNumber",
          EXISTS (SELECT 1 FROM document_versions newer WHERE
            (newer.workspace_id,newer.document_id)=(c.workspace_id,c.policy_document)
            AND newer.sequence>c.policy_sequence) AS "policyStale",
          (p.current_revision<>c.provision_revision OR EXISTS
            (SELECT 1 FROM document_versions newer WHERE
             (newer.workspace_id,newer.document_id)=(c.workspace_id,c.legal_document)
             AND newer.sequence>c.legal_sequence)) AS "legalStale",
          jsonb_build_object('kind','provision','documentId',c.legal_document,
           'sequence',c.legal_sequence,'provisionId',c.provision_id,'revision',c.provision_revision) AS legal,
          jsonb_build_object('kind','passage','documentId',c.policy_document,
           'sequence',c.policy_sequence,'anchorKind',c.anchor_kind,'anchorNumber',c.anchor_number,
           'start',c.span_start,'end',c.span_end) AS policy
         FROM source_connections c JOIN documents pd ON (pd.workspace_id,pd.id)=(c.workspace_id,c.policy_document)
         JOIN legal_instruments i ON (i.workspace_id,i.document_id)=(c.workspace_id,c.legal_document)
         JOIN legal_sources s ON (s.workspace_id,s.id)=(i.workspace_id,i.source_id)
         JOIN provisions p ON (p.workspace_id,p.document_id,p.id)=(c.workspace_id,c.legal_document,c.provision_id)
         JOIN provision_versions v ON (v.workspace_id,v.document_id,v.provision_id,v.revision)=
           (c.workspace_id,c.legal_document,c.provision_id,c.provision_revision)
         WHERE c.workspace_id=$2 AND NOT c.retracted AND ${authorized}
           AND ($3::uuid IS NULL OR c.id>$3)
           AND ($4::uuid IS NULL OR $4 IN (c.policy_document,c.legal_document))
           AND ($5::uuid IS NULL OR c.provision_id=$5)
           AND ($6::uuid IS NULL OR c.id=$6)
         ORDER BY c.id LIMIT 26`,
        [
          ...params,
          after ?? null,
          documentId ?? null,
          provisionId ?? null,
          connectionId ?? null,
        ],
      );
      const role = await db.query<{ allowed: boolean }>(
        `SELECT ${editor} AS allowed`,
        params,
      );
      return {
        items: result.rows.slice(0, 25),
        next: result.rows[25] ? result.rows[24]?.id : null,
        canEdit: role.rows[0]?.allowed ?? false,
      };
    });

    routes.get(`${path}/policies`, async (request) => {
      const { params } = await context(request);
      const { q, after } = parse(
        z.object({
          q: z.string().trim().max(120).default(""),
          after: z.uuid().optional(),
        }),
        request.query,
      );
      const result = await db.query<{
        id: string;
        titleEn: string;
        titleDv: string;
      }>(
        `SELECT d.id,d.title_en AS "titleEn",d.title_dv AS "titleDv"
          FROM documents d JOIN ingestion_jobs j ON (j.workspace_id,j.document_id)=(d.workspace_id,d.id)
          ${policySourceAccess} AND j.status='ready' AND ${editor}
          AND ($4::uuid IS NULL OR d.id>$4)
          AND (strpos(lower(d.title_en),lower($3))>0 OR strpos(lower(d.title_dv),lower($3))>0)
          ORDER BY d.id LIMIT 26`,
        [...params, q, after ?? null],
      );
      return {
        items: result.rows.slice(0, 25),
        next: result.rows[25] ? result.rows[24]?.id : null,
      };
    });

    routes.post(path, { bodyLimit: 16000 }, async (request, reply) => {
      const { params } = await context(request);
      const { legal, policy, relation, rationale } = parse(
        connectionCreate,
        request.body,
      );
      const result = await db.query<{ anchor: unknown }>(
        `SELECT a.value AS anchor FROM documents d
         JOIN ingestion_jobs j ON (j.workspace_id,j.document_id)=(d.workspace_id,d.id)
         CROSS JOIN LATERAL jsonb_array_elements(j.anchors) a(value)
         ${policySourceAccess} AND ${editor} AND (d.id,j.version_sequence)=($3,$4)
          AND j.status='ready' AND a.value->>'kind'=$5 AND a.value->>'number'=$6
          AND EXISTS (SELECT 1 ${legalVersions} ${legalSourceAccess}
           AND (d.id,v.document_sequence,v.provision_id,v.revision)=($7,$8,$9,$10)
           AND v.state='reviewed')`,
        [
          ...params,
          policy.documentId,
          policy.sequence,
          policy.anchorKind,
          String(policy.anchorNumber),
          legal.documentId,
          legal.sequence,
          legal.provisionId,
          legal.revision,
        ],
      );
      if (!result.rows[0]) throw notFound();
      const anchor = parse(extractedAnchorSchema, result.rows[0].anchor);
      const passage = passageText(anchor.text, policy.start, policy.end);
      if (!passage) throw new ProvisionError(400, "INVALID_INPUT");
      const inserted = await db.query<{ connection_id: string }>(
        `WITH changed AS (
          INSERT INTO source_connections (workspace_id,policy_document,policy_sequence,
            anchor_kind,anchor_number,span_start,span_end,passage,legal_document,legal_sequence,
            provision_id,provision_revision,relation,creator,rationale)
          SELECT $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$1,$15
          WHERE ${editor}
            AND EXISTS (SELECT 1 FROM documents d JOIN ingestion_jobs j
              ON (j.workspace_id,j.document_id)=(d.workspace_id,d.id)
              ${policySourceAccess} AND (d.id,j.version_sequence)=($3,$4)
              AND j.status='ready' AND j.anchors @> jsonb_build_array($16::jsonb))
            AND EXISTS (SELECT 1 ${legalVersions} ${legalSourceAccess}
               AND (d.id,v.document_sequence,v.provision_id,v.revision)=($10,$11,$12,$13)
               AND v.state='reviewed')
          RETURNING *) ${journal}`,
        [
          ...params,
          policy.documentId,
          policy.sequence,
          policy.anchorKind,
          policy.anchorNumber,
          policy.start,
          policy.end,
          passage,
          legal.documentId,
          legal.sequence,
          legal.provisionId,
          legal.revision,
          relation,
          rationale,
          JSON.stringify(anchor),
        ],
      );
      if (!inserted.rows[0]) throw notFound();
      return reply.code(201).send({ id: inserted.rows[0].connection_id });
    });

    routes.post(
      `${path}/:id/revisions`,
      { bodyLimit: 12000 },
      async (request, reply) => {
        const { params, id } = await context(request);
        const edit = parse(connectionChange, request.body);
        const result = await db.query(
          `WITH eligible AS (
           SELECT c.id,c.revision FROM source_connections c
           WHERE (c.workspace_id,c.id)=($2,$3) AND NOT c.retracted AND ${editor} AND ${authorized}
         ), changed AS (
           UPDATE source_connections c SET revision=c.revision+1,
             rationale=COALESCE($5,c.rationale),retracted=$6
           FROM eligible e WHERE (c.workspace_id,c.id)=($2,e.id)
             AND c.revision=$4 AND NOT c.retracted RETURNING c.*
         ), recorded AS (${journal})
         SELECT EXISTS (SELECT 1 FROM eligible) AS eligible,
           EXISTS (SELECT 1 FROM recorded) AS changed`,
          [
            ...params,
            id,
            edit.revision,
            edit.action === "revise" ? edit.rationale : null,
            edit.action === "retract",
          ],
        );
        const row = result.rows[0];
        if (!row.eligible) throw notFound();
        if (!row.changed) throw new ProvisionError(409, "REVISION_CONFLICT");
        return reply.code(204).send();
      },
    );
  });
}
