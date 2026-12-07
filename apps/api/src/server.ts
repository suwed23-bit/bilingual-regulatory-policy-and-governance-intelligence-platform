import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { createApp } from "./app.js";
import { authConfig } from "./auth-config.js";
import { registerIdentity } from "./identity.js";

const app = createApp();
try {
  const config = authConfig(process.env);
  if (config) {
    const configuredRoot = process.env.PB_PRIVATE_DOCUMENT_ROOT;
    let documentRoot: string | undefined;
    if (configuredRoot) {
      if (!isAbsolute(configuredRoot))
        throw new Error("Expected absolute storage path");
      documentRoot = await realpath(configuredRoot);
      const fromRepo = relative(await realpath(process.cwd()), documentRoot);
      if (
        (!isAbsolute(fromRepo) &&
          fromRepo !== ".." &&
          !fromRepo.startsWith(`..${sep}`)) ||
        !(await stat(documentRoot)).isDirectory()
      ) {
        throw new Error(
          "Expected private document directory outside the project",
        );
      }
    }
    const ingestionEnabled = process.env.PB_INGESTION_ENABLED === "true";
    if (ingestionEnabled && !documentRoot)
      throw new Error("Ingestion requires private storage");
    await registerIdentity(app, config, documentRoot, ingestionEnabled);
  } else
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
