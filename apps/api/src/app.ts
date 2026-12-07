import Fastify from "fastify";
import { healthSchema } from "../../../packages/contracts/src/index.js";

export function createApp() {
  const app = Fastify({
    logger: false,
    bodyLimit: 8192,
    requestTimeout: 10000,
  });
  app.addHook("onRequest", async (_request, reply) => {
    reply.headers({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    });
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({ code: "NOT_FOUND", requestId: request.id }),
  );
  app.setErrorHandler((error, request, reply) => {
    const status =
      error instanceof Error && "statusCode" in error
        ? error.statusCode
        : undefined;
    const invalid =
      typeof status === "number" &&
      Number.isInteger(status) &&
      status >= 400 &&
      status < 500;
    return reply.code(invalid ? status : 500).send({
      code: invalid ? "INVALID_REQUEST" : "INTERNAL_ERROR",
      requestId: request.id,
    });
  });
  app.get("/api/v1/health", async () => healthSchema.parse({ status: "ok" }));
  return app;
}
