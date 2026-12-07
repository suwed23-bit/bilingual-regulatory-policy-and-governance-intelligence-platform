import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "./app.js";

test("health is versioned and unknown routes return sanitized errors", async () => {
  const app = createApp();
  try {
    const health = await app.inject("/api/v1/health");
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: "ok" });
    assert.equal(health.headers["cache-control"], "no-store");
    assert.equal(health.headers["x-content-type-options"], "nosniff");
    const missing = await app.inject("/synthetic-sensitive-path");
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().code, "NOT_FOUND");
    assert.ok(missing.json().requestId);
    assert.doesNotMatch(missing.body, /synthetic-sensitive-path/);
  } finally {
    await app.close();
  }
});
