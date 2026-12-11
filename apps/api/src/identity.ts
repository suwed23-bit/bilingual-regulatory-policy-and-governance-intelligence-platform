import { registerKnowledge } from "./knowledge.js";
import { registerCorpus } from "./corpus.js";
import { registerConnections } from "./connections.js";
import { registerTranslation } from "./translation.js";
import { localTranslator } from "./translation-provider.js";
import { startTranslationWorker } from "./translation-worker.js";
import { createHash, randomBytes } from "node:crypto";
import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as oidc from "openid-client";
import { Pool } from "pg";
import { z } from "zod";
import {
  identitySchema,
  workspaceListSchema,
  workspaceSchema,
} from "../../../packages/contracts/src/index.js";
import { registerDocuments } from "./documents.js";
import { startIngestionWorker } from "./ingestion-worker.js";
import type { AuthConfig } from "./auth-config.js";

const loginLifetime = 300;
const sessionLifetime = 3600;
const loginCookie = "pb_login";
const sessionCookie = "pb_session";
const token = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export async function registerIdentity(
  app: FastifyInstance,
  config: AuthConfig,
  documentRoot?: string,
  ingestionEnabled = false,
) {
  const origin = new URL(config.origin);
  const callback = new URL("/api/v1/auth/callback", origin);
  const issuerUrl = new URL(config.issuer);
  const client = await oidc.discovery(
    issuerUrl,
    config.clientId,
    config.clientSecret,
    undefined,
    {
      ...(config.previewBackchannel && {
        [oidc.customFetch]: (input, init) => {
          const target = new URL(input);
          if (
            target.origin !== issuerUrl.origin ||
            !target.pathname.startsWith("/preview-idp/")
          ) {
            throw new Error("Unexpected preview identity endpoint");
          }
          const local = new URL("http://127.0.0.1:8084");
          local.pathname = target.pathname;
          local.search = target.search;
          return fetch(local, {
            ...init,
            body:
              init.body instanceof Uint8Array
                ? Uint8Array.from(init.body)
                : init.body,
            redirect: "error",
          });
        },
      }),
      execute:
        issuerUrl.protocol === "http:"
          ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
          : [oidc.enableNonRepudiationChecks],
    },
  );
  const db = new Pool({
    connectionString: config.databaseUrl,
    max: 5,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
  });
  app.addHook("onClose", async () => db.end());
  await app.register(cookie);

  const attributes = {
    path: "/",
    httpOnly: true,
    secure: origin.protocol === "https:",
    sameSite: "lax" as const,
  };

  async function principal(
    request: FastifyRequest,
  ): Promise<string | undefined> {
    const session = request.cookies[sessionCookie];
    if (!session) return undefined;
    const result = await db.query<{ user_id: string }>(
      "SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()",
      [digest(session)],
    );
    return result.rows[0]?.user_id;
  }

  if (process.env.PB_KNOWLEDGE_ENABLED === "true")
    registerKnowledge(app, db, principal, origin.origin);

  if (process.env.PB_CORPUS_ENABLED === "true")
    registerCorpus(app, db, principal, origin.origin);

  if (documentRoot) {
    if (
      ingestionEnabled &&
      process.env.PB_LEGAL_ENABLED === "true" &&
      process.env.PB_CONNECTIONS_ENABLED === "true"
    )
      registerConnections(app, db, principal, origin.origin);
    registerDocuments(
      app,
      db,
      principal,
      documentRoot,
      ingestionEnabled ? origin.origin : undefined,
    );
    const translator = ingestionEnabled
      ? await localTranslator(process.env)
      : undefined;
    registerTranslation(app, db, principal, origin.origin, Boolean(translator));
    if (translator) startTranslationWorker(app, db, translator);
    if (ingestionEnabled) startIngestionWorker(app, db, documentRoot);
  }

  app.get("/api/v1/auth/session", async (request) =>
    identitySchema.parse({
      enabled: true,
      signedIn: Boolean(await principal(request)),
    }),
  );

  app.get("/api/v1/auth/login", async (_request, reply) => {
    const key = token();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const verifier = oidc.randomPKCECodeVerifier();
    await db.query("DELETE FROM login_attempts WHERE expires_at <= now()");
    await db.query(
      "INSERT INTO login_attempts VALUES ($1, $2, $3, $4, now() + $5 * interval '1 second')",
      [digest(key), state, nonce, verifier, loginLifetime],
    );
    const target = oidc.buildAuthorizationUrl(client, {
      redirect_uri: callback.href,
      scope: "openid",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state,
      nonce,
    });
    return reply
      .setCookie(loginCookie, key, { ...attributes, maxAge: loginLifetime })
      .redirect(target.href);
  });

  app.get("/api/v1/auth/callback", async (request, reply) => {
    const key = request.cookies[loginCookie];
    reply.clearCookie(loginCookie, attributes);
    const reject = () =>
      reply.code(400).send({ code: "INVALID_CALLBACK", requestId: request.id });
    if (!key) return reject();

    const {
      rows: [attempt],
    } = await db.query<{ state: string; nonce: string; verifier: string }>(
      "DELETE FROM login_attempts WHERE token_hash = $1 AND expires_at > now() RETURNING state, nonce, verifier",
      [digest(key)],
    );
    if (!attempt) return reject();

    const returned = new URL(callback);
    returned.search = new URL(request.url, origin).search;
    let subject: string | undefined;
    try {
      const tokens = await oidc.authorizationCodeGrant(client, returned, {
        pkceCodeVerifier: attempt.verifier,
        expectedState: attempt.state,
        expectedNonce: attempt.nonce,
        idTokenExpected: true,
      });
      subject = tokens.claims()?.sub;
    } catch {
      return reject();
    }
    if (!subject) return reject();

    const session = token();
    const previous = request.cookies[sessionCookie];
    const connection = await db.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(
        "INSERT INTO users (issuer, subject) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [config.issuer, subject],
      );
      await connection.query(
        "DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1",
        [previous ? digest(previous) : null],
      );
      await connection.query(
        "INSERT INTO sessions SELECT $1, id, now() + $2 * interval '1 second' FROM users WHERE issuer = $3 AND subject = $4",
        [digest(session), sessionLifetime, config.issuer, subject],
      );
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
    return reply
      .setCookie(sessionCookie, session, {
        ...attributes,
        maxAge: sessionLifetime,
      })
      .redirect("/");
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    if (request.headers.origin !== origin.origin) {
      return reply.code(403).send({ code: "FORBIDDEN", requestId: request.id });
    }
    const session = request.cookies[sessionCookie];
    if (session)
      await db.query("DELETE FROM sessions WHERE token_hash = $1", [
        digest(session),
      ]);
    return reply.clearCookie(sessionCookie, attributes).code(204).send();
  });

  const authorizedWorkspaces = `SELECT w.id, w.name, m.role FROM memberships m
    JOIN workspaces w ON w.id = m.workspace_id
    WHERE m.user_id = $1 AND m.status = 'active'`;

  app.get("/api/v1/workspaces", async (request, reply) => {
    const user = await principal(request);
    if (!user)
      return reply
        .code(401)
        .send({ code: "UNAUTHENTICATED", requestId: request.id });
    const result = await db.query(
      `${authorizedWorkspaces} ORDER BY w.name, w.id`,
      [user],
    );
    return workspaceListSchema.parse(result.rows);
  });

  app.get<{ Params: { id: string } }>(
    "/api/v1/workspaces/:id",
    async (request, reply) => {
      const user = await principal(request);
      if (!user)
        return reply
          .code(401)
          .send({ code: "UNAUTHENTICATED", requestId: request.id });
      const id = z.uuid().safeParse(request.params.id);
      if (id.success) {
        const result = await db.query(`${authorizedWorkspaces} AND w.id = $2`, [
          user,
          id.data,
        ]);
        if (result.rows[0]) return workspaceSchema.parse(result.rows[0]);
      }
      return reply.code(404).send({ code: "NOT_FOUND", requestId: request.id });
    },
  );
}
