import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, lstat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { extractedAnchorSchema } from "../../../packages/contracts/src/index.js";

const parser = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".ts")
      ? "./ingestion-parser.ts"
      : "./ingestion-parser.js",
    import.meta.url,
  ),
);

interface Claim {
  workspace_id: string;
  document_id: string;
  object_key: string;
  byte_size: number;
  sha256: string;
  media: "text" | "pdf";
  attempts: number;
}

export function quarantinePath(root: string, key: string) {
  return join(root, `.quarantine-${z.uuid().parse(key)}`);
}

export function removeQuarantine(path: string) {
  return unlink(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

type Anchor = z.infer<typeof extractedAnchorSchema>;

export function extractOriginal(
  source: string,
  media: Claim["media"],
  size: number,
  digest: string,
): Promise<Anchor[]> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [
        "--max-old-space-size=128",
        "--permission",
        `--allow-fs-read=${dirname(parser)}`,
        `--allow-fs-read=${join(process.cwd(), "node_modules")}`,
        `--allow-fs-read=${source}`,
        parser,
        media,
        source,
        String(size),
        digest,
      ],
      {
        env: {},
        timeout: 12_000,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
      (error, stdout) => {
        if (error) return reject(new Error("Extraction failed"));
        try {
          resolve(z.array(extractedAnchorSchema).parse(JSON.parse(stdout)));
        } catch {
          reject(new Error("Invalid extraction result"));
        }
      },
    );
    child.stdin?.end();
  });
}

async function promote(source: string, destination: string) {
  try {
    await link(source, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const [pending, existing] = await Promise.all([
      lstat(source),
      lstat(destination),
    ]);
    if (pending.dev !== existing.dev || pending.ino !== existing.ino)
      throw error;
  }
}

async function discardOriginal(root: string, key: string) {
  const source = quarantinePath(root, key);
  const destination = join(root, key);
  const sameFile = await Promise.all([lstat(source), lstat(destination)])
    .then(
      ([pending, existing]) =>
        pending.dev === existing.dev && pending.ino === existing.ino,
    )
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    });
  if (sameFile) await removeQuarantine(destination);
  await removeQuarantine(source);
}

export async function processIngestion(db: Pool, root: string) {
  const expired = await db.query<{ object_key: string }>(`
    WITH expired AS (
      SELECT workspace_id, document_id FROM ingestion_jobs
      WHERE status = 'processing' AND attempts >= 2 AND lease_until < now()
      ORDER BY lease_until LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE ingestion_jobs j SET status = 'failed', lease_id = NULL, lease_until = NULL
    FROM expired WHERE j.workspace_id = expired.workspace_id AND j.document_id = expired.document_id
    RETURNING j.object_key`);
  if (expired.rows[0]) await discardOriginal(root, expired.rows[0].object_key);
  const lease = randomUUID();
  const {
    rows: [job],
  } = await db.query<Claim>(
    `
    WITH next AS (
      SELECT workspace_id, document_id FROM ingestion_jobs
      WHERE attempts < 2 AND (status = 'queued' OR (status = 'processing' AND lease_until < now()))
      ORDER BY created_at, document_id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE ingestion_jobs j SET status = 'processing', lease_id = $1,
      lease_until = now() + interval '45 seconds', attempts = j.attempts + 1
    FROM next WHERE j.workspace_id = next.workspace_id AND j.document_id = next.document_id
    RETURNING j.*`,
    [lease],
  );
  if (!job) return false;
  const params = [job.workspace_id, job.document_id, lease];
  const source = quarantinePath(root, job.object_key);
  let anchors: Anchor[] | undefined;
  try {
    anchors = await extractOriginal(
      source,
      job.media,
      job.byte_size,
      job.sha256,
    );
  } catch {
    const status = job.attempts === 2 ? "failed" : "queued";
    const result = await db.query(
      `
      UPDATE ingestion_jobs SET status = $4, lease_id = NULL, lease_until = NULL
      WHERE workspace_id = $1 AND document_id = $2 AND lease_id = $3`,
      [...params, status],
    );
    if (status === "failed" && result.rowCount)
      await discardOriginal(root, job.object_key);
    return true;
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      `
      SELECT 1 FROM ingestion_jobs WHERE workspace_id = $1 AND document_id = $2
      AND lease_id = $3 FOR UPDATE`,
      params,
    );
    if (!locked.rowCount) {
      await client.query("ROLLBACK");
      return true;
    }
    await client.query(
      `
      INSERT INTO document_versions (workspace_id, document_id, sequence, object_key, byte_size, sha256)
      VALUES ($1, $2, 1, $3, $4, $5)`,
      [
        job.workspace_id,
        job.document_id,
        job.object_key,
        job.byte_size,
        job.sha256,
      ],
    );
    await client.query(
      `
      UPDATE ingestion_jobs SET status = $4, lease_id = NULL, lease_until = NULL,
      version_sequence = 1, anchors = $5::jsonb
      WHERE workspace_id = $1 AND document_id = $2 AND lease_id = $3`,
      [
        ...params,
        anchors.some((anchor) => anchor.text.trim()) ? "ready" : "needs_ocr",
        JSON.stringify(anchors),
      ],
    );
    await promote(source, join(root, job.object_key));
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await removeQuarantine(source);
  return true;
}

export function startIngestionWorker(
  app: FastifyInstance,
  db: Pool,
  root: string,
) {
  let active: Promise<void> | undefined;
  const timer = setInterval(() => {
    active ??= processIngestion(db, root)
      .then(() => {})
      .catch(() => app.log.error("Private ingestion worker failed"))
      .finally(() => {
        active = undefined;
      });
  }, 1000).unref();
  app.addHook("preClose", async () => {
    clearInterval(timer);
    await active;
  });
}
