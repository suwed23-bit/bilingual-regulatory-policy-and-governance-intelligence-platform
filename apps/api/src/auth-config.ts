import { z } from "zod";

const configSchema = z.strictObject({
  databaseUrl: z.url(),
  issuer: z.url(),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  origin: z.url(),
  previewBackchannel: z.boolean().optional(),
});

export type AuthConfig = z.infer<typeof configSchema>;

export function authConfig(env: NodeJS.ProcessEnv): AuthConfig | undefined {
  if (!env.PB_AUTH_ENABLED || env.PB_AUTH_ENABLED === "false") return undefined;
  if (env.PB_AUTH_ENABLED !== "true")
    throw new Error("Invalid PB_AUTH_ENABLED");

  const config = configSchema.parse({
    databaseUrl: env.PB_DATABASE_URL,
    issuer: env.PB_OIDC_ISSUER,
    clientId: env.PB_OIDC_CLIENT_ID,
    clientSecret: env.PB_OIDC_CLIENT_SECRET,
    origin: env.PB_APP_ORIGIN,
    previewBackchannel: env.PB_OIDC_PREVIEW_BACKCHANNEL === "true" || undefined,
  });
  const origin = new URL(config.origin);
  const issuer = new URL(config.issuer);
  for (const url of [origin, issuer]) {
    const loopback = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    ) {
      throw new Error("Unsafe authentication URL");
    }
  }
  if (
    origin.origin !== config.origin ||
    !["postgres:", "postgresql:"].includes(new URL(config.databaseUrl).protocol)
  ) {
    throw new Error("Invalid application origin or database scheme");
  }
  if (
    config.previewBackchannel &&
    (origin.protocol !== "https:" ||
      issuer.origin !== origin.origin ||
      issuer.pathname !== "/preview-idp/realms/policybridge")
  )
    throw new Error("Invalid preview identity endpoint");
  return config;
}
