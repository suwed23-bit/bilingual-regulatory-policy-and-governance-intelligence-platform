import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseEnv } from "node:util";

test("configuration template disables external processing", () => {
  const env = parseEnv(readFileSync(".env.example", "utf8"));
  assert.deepEqual(env, {
    APP_ENV: "development",
    PB_AUTH_ENABLED: "false",
    PB_TRANSLATION_EVALUATION: "false",
    PB_CORPUS_ENABLED: "false",
    PB_LEGAL_ENABLED: "false",
    PB_CONNECTIONS_ENABLED: "false",
    PB_KNOWLEDGE_ENABLED: "false",
    AI_ENABLED: "false",
    ALLOW_EXTERNAL_PRIVATE_PROCESSING: "false",
  });
});
