import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const forwarded =
  process.env.PB_OIDC_PREVIEW_BACKCHANNEL === "true" &&
  process.env.PB_APP_ORIGIN
    ? new URL(process.env.PB_APP_ORIGIN).hostname
    : undefined;

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    strictPort: true,
    allowedHosts: forwarded ? [forwarded] : [],
    proxy: {
      "/api": "http://127.0.0.1:3001",
      ...(forwarded && {
        "^/preview-idp/(?:realms/policybridge(?:/|$)|resources/)": {
          target: "http://127.0.0.1:8084",
          configure(proxy) {
            proxy.on("proxyReq", (request) => {
              for (const header of ["authorization", "x-github-token"])
                request.removeHeader(header);
              const cookies = request.getHeader("cookie");
              const identityCookies =
                typeof cookies === "string"
                  ? cookies
                      .split(";")
                      .filter((entry) =>
                        /^(?:AUTH_SESSION_ID|KC_RESTART|KEYCLOAK_IDENTITY|KEYCLOAK_SESSION|KC_AUTH_SESSION_HASH)(?:_LEGACY)?=/.test(
                          entry.trim(),
                        ),
                      )
                      .join(";")
                  : "";
              if (identityCookies) request.setHeader("cookie", identityCookies);
              else request.removeHeader("cookie");
            });
          },
        },
      }),
    },
  },
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
