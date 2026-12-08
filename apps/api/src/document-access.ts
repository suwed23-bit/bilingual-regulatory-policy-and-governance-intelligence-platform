import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyReply } from "fastify";
import { z } from "zod";

export const documentAccess = `WHERE d.workspace_id = $2 AND EXISTS (
  SELECT 1 FROM memberships m WHERE m.user_id = $1
  AND m.workspace_id = d.workspace_id AND m.status = 'active'
) AND (d.visibility = 'workspace' OR EXISTS (
  SELECT 1 FROM document_acl a WHERE a.workspace_id = d.workspace_id
  AND a.document_id = d.id AND a.user_id = $1
))`;

export async function serveOriginal(
  root: string,
  version: { object_key: string; byte_size: number },
  reply: FastifyReply,
) {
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
}
