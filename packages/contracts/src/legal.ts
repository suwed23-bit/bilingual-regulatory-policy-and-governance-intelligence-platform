import { z } from "zod";

const short = z.string().trim().min(1).max(240);
const date = z.iso.date().nullable();

export const legalSourceInput = z.strictObject({
  title: short,
  number: short,
  jurisdiction: short,
  issuer: short,
  edition: short,
  url: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password;
    })
    .nullable(),
  language: z.enum(["en", "dv"]),
  published: date,
  effective: date,
  status: z.enum(["unknown", "in-force", "amended", "repealed"]),
  authority: z.enum([
    "unknown",
    "original",
    "official-translation",
    "functional-translation",
  ]),
  verified: z.boolean(),
  synthetic: z.boolean(),
});

export const legalRightsInput = z
  .strictObject({
    revision: z.number().int().positive(),
    decision: z.enum(["permitted", "denied", "revoked"]),
    evidence: z.string().trim().min(1).max(1000),
    acquisition: z.boolean(),
    storage: z.boolean(),
    indexing: z.boolean(),
    display: z.boolean(),
    export: z.boolean(),
  })
  .refine(
    (input) =>
      input.decision !== "permitted" ||
      (input.acquisition && input.storage && input.indexing && input.display),
  );

export const provisionSpan = z
  .strictObject({
    kind: z.enum(["line", "page"]),
    number: z.number().int().positive().max(5000),
    start: z.number().int().min(0).max(250000),
    end: z.number().int().positive().max(250000),
  })
  .refine((span) => span.start < span.end);

const provisionDraft = z.strictObject({
  number: short,
  kind: z.enum(["section", "subsection", "schedule"]),
  order: z.number().int().min(0).max(10000),
  parent: z
    .strictObject({ id: z.uuid(), revision: z.number().int().positive() })
    .nullable(),
  spans: z.array(provisionSpan).min(1).max(40),
  correction: z.string().trim().min(1).max(20000).nullable(),
  reviewed: z.boolean(),
});
export const provisionChange = z
  .strictObject({
    action: z.enum(["create", "revise", "split", "merge"]),
    before: z
      .array(
        z.strictObject({ id: z.uuid(), revision: z.number().int().positive() }),
      )
      .max(8),
    drafts: z.array(provisionDraft).min(1).max(8),
  })
  .superRefine((input, ctx) => {
    const { action, before, drafts } = input;
    const unique =
      new Set(before.map((entry) => entry.id)).size === before.length;
    const valid =
      action === "create"
        ? before.length === 0
        : action === "revise"
          ? before.length === 1 && drafts.length === 1
          : action === "split"
            ? before.length === 1 && drafts.length >= 2
            : before.length >= 2 && drafts.length === 1;
    if (!unique || !valid)
      ctx.addIssue({ code: "custom", message: "Invalid provision change" });
  });
