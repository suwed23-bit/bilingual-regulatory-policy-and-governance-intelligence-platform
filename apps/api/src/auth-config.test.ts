import assert from "node:assert/strict";
import { test } from "node:test";
import { authConfig } from "./auth-config.js";

const valid = {
  PB_AUTH_ENABLED: "true",
  PB_DATABASE_URL: "postgresql://localhost/example",
  PB_OIDC_ISSUER: "http://localhost:8080/realms/policybridge",
  PB_OIDC_CLIENT_ID: "policybridge",
  PB_OIDC_CLIENT_SECRET: "synthetic",
  PB_APP_ORIGIN: "http://localhost:5173",
};

test("identity is opt-in and validates redirects and transport", () => {
  assert.equal(authConfig({}), undefined);
  assert.equal(authConfig(valid)?.origin, valid.PB_APP_ORIGIN);
  assert.throws(
    () => authConfig({ ...valid, PB_OIDC_ISSUER: "http://example.invalid" }),
    /Unsafe/,
  );
  assert.throws(
    () => authConfig({ ...valid, PB_APP_ORIGIN: "http://localhost:5173/path" }),
    /Invalid/,
  );
  assert.throws(() => authConfig({ ...valid, PB_OIDC_CLIENT_SECRET: "" }));
});
