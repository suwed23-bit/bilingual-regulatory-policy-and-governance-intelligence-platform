import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { knowledgeCreate, knowledgeSummary } from "./knowledge.js";

test("knowledge retains pasted text and requires nested exact ranges", () => {
  const originalText = " 12. މާއްދާ\n";
  const id = randomUUID();
  const parent = {
    id,
    parentId: null,
    number: "12",
    start: 1,
    end: originalText.length,
  };
  const child = {
    id: randomUUID(),
    parentId: id,
    number: "12(a)",
    start: 5,
    end: originalText.length - 1,
  };
  const draft = {
    category: "law",
    title: " Synthetic law ",
    language: "dv",
    instrumentNumber: "",
    issuer: "",
    jurisdiction: "",
    edition: "",
    effectiveDate: "",
    sourceUrl: "",
    provenance: "",
    text: originalText,
    provisions: [parent, child],
  };
  assert.equal(
    knowledgeCreate.parse({ originalText, draft }).originalText,
    originalText,
  );
  assert.equal(
    knowledgeSummary.parse({ ...draft, id, revision: 1 }).title,
    "Synthetic law",
  );
  for (const provisions of [
    [child, parent],
    [parent, { ...child, end: originalText.length + 1 }],
    [parent, { ...child, id }],
  ]) {
    assert.equal(
      knowledgeCreate.safeParse({
        originalText,
        draft: { ...draft, provisions },
      }).success,
      false,
    );
  }
});
