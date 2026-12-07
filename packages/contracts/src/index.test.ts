import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPreferences,
  healthSchema,
  preferencesSchema,
} from "./index.js";

test("validates health and strictly bounds preferences", () => {
  assert.deepEqual(
    preferencesSchema.parse(defaultPreferences),
    defaultPreferences,
  );
  assert.equal(
    preferencesSchema.safeParse({ locale: "ar", theme: "dark" }).success,
    false,
  );
  assert.equal(
    healthSchema.safeParse({ status: "ok", secret: "synthetic" }).success,
    false,
  );
});
