import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { LocalTranslator } from "./translation-provider.js";

export const jobKey =
  "(workspace_id, document_id, version_sequence, anchor_number, source_language)";
export const requestedAccess = `EXISTS (
  SELECT 1 FROM documents d JOIN memberships m ON m.workspace_id = d.workspace_id
  WHERE (d.workspace_id, d.id) = (j.workspace_id, j.document_id)
  AND m.user_id = j.requested_by AND m.status = 'active'
  AND m.role IN ('owner', 'admin', 'editor', 'reviewer')
  AND NOT COALESCE((to_jsonb(d)->>'legal_only')::boolean, false)
  AND (d.visibility = 'workspace' OR EXISTS (
    SELECT 1 FROM document_acl a WHERE (a.workspace_id, a.document_id, a.user_id)
      = (j.workspace_id, j.document_id, j.requested_by)
  ))
)`;

export function startTranslationWorker(
  app: FastifyInstance,
  db: Pool,
  provider: LocalTranslator,
) {
  const controller = new AbortController();
  let running: Promise<void> | undefined;
  async function processJob() {
    await db.query(`UPDATE translation_jobs j
      SET status = 'failed', lease_id = NULL, lease_until = NULL
      WHERE (status = 'queued' OR (status = 'processing' AND lease_until <= now()))
      AND (attempts >= 2 OR NOT ${requestedAccess})`);
    const lease = randomUUID();
    const {
      rows: [job],
    } = await db.query<{ text: string; source_language: "en" | "dv" }>(
      `
      WITH candidate AS (
        SELECT j.* FROM translation_jobs j
        WHERE (status = 'queued' OR (status = 'processing' AND lease_until <= now()))
          AND attempts < 2 AND ${requestedAccess}
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
      ), claimed AS (
        UPDATE translation_jobs j SET status = 'processing', attempts = j.attempts + 1,
          lease_id = $1, lease_until = now() + interval '45 seconds'
        FROM candidate c WHERE (j.workspace_id, j.document_id, j.version_sequence, j.anchor_number, j.source_language)
          = (c.workspace_id, c.document_id, c.version_sequence, c.anchor_number, c.source_language)
        RETURNING j.*
      )
      SELECT a->>'text' AS text, j.source_language
      FROM claimed j JOIN ingestion_jobs i USING (workspace_id, document_id, version_sequence)
      CROSS JOIN LATERAL jsonb_array_elements(i.anchors) a
      WHERE (a->>'number')::int = j.anchor_number AND i.status = 'ready'`,
      [lease],
    );
    if (!job) return;
    try {
      const result = await provider.translate(
        job.text,
        job.source_language === "en" ? "dv" : "en",
        controller.signal,
      );
      await db.query(
        `
        WITH published AS (
          UPDATE translation_jobs j SET status = 'ready', model = $2, revision = 1,
            lease_id = NULL, lease_until = NULL
          WHERE lease_id = $1 AND lease_until > now() AND ${requestedAccess}
          RETURNING workspace_id, document_id, version_sequence, anchor_number, source_language, requested_by
        )
        INSERT INTO translation_revisions ${jobKey.slice(0, -1)}, revision, text, actor_id, reviewed)
        SELECT workspace_id, document_id, version_sequence, anchor_number, source_language,
          1, $3, requested_by, false FROM published`,
        [lease, provider.model, result],
      );
    } catch {
      await db.query(
        `UPDATE translation_jobs
        SET status = CASE WHEN attempts >= 2 THEN 'failed' ELSE 'queued' END,
            lease_id = NULL, lease_until = NULL WHERE lease_id = $1`,
        [lease],
      );
    }
  }
  const timer = setInterval(() => {
    if (!running)
      running = processJob()
        .catch(() => {
          app.log.warn("Translation queue check failed");
        })
        .finally(() => {
          running = undefined;
        });
  }, 1500);
  timer.unref();
  app.addHook("preClose", async () => {
    clearInterval(timer);
    controller.abort();
    await running;
  });
}
