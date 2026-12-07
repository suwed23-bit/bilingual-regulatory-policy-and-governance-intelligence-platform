import { createApp } from "./app.js";
import { authConfig } from "./auth-config.js";
import { registerIdentity } from "./identity.js";

const app = createApp();
try {
  const config = authConfig(process.env);
  if (config) await registerIdentity(app, config);
  else
    app.get("/api/v1/auth/session", async () => ({
      enabled: false,
      signedIn: false,
    }));
  await app.listen({ host: "127.0.0.1", port: 3001 });
} catch {
  app.log.error("API startup failed");
  console.error(
    "API startup failed. Check local configuration, database and OIDC availability.",
  );
  process.exitCode = 1;
  await app.close();
}
