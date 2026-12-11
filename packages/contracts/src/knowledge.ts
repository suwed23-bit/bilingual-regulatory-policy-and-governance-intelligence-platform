import { z } from "zod";

export const knowledgeCategory = z.enum([
  "law",
  "regulation",
  "guideline",
  "standard",
]);
const sourceText = z
  .string()
  .min(1)
  .max(60000)
  .refine((value) => value.trim().length > 0 && !value.includes("\0"));

const provision = z.object({
  id: z.uuid(),
  number: z.string().trim().min(1).max(80),
  parentId: z.uuid().nullable(),
  start: z.int().nonnegative(),
  end: z.int().positive(),
});

const knowledgeFields = z.object({
  category: knowledgeCategory,
  title: z.string().trim().min(1).max(240),
  language: z.enum(["en", "dv"]),
  instrumentNumber: z.string().trim().max(120),
  issuer: z.string().trim().max(240),
  jurisdiction: z.string().trim().max(120),
  edition: z.string().trim().max(120),
  effectiveDate: z.union([z.iso.date(), z.literal("")]),
  sourceUrl: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]),
  provenance: z.string().trim().max(1000),
  text: sourceText,
  provisions: z.array(provision).max(300),
});

export const knowledgeDraft = knowledgeFields.superRefine(
  ({ text, provisions }, ctx) => {
    const seen = new Map<string, z.infer<typeof provision>>();
    for (const [index, item] of provisions.entries()) {
      const parent = item.parentId ? seen.get(item.parentId) : undefined;
      if (
        seen.has(item.id) ||
        item.start >= item.end ||
        item.end > text.length ||
        (item.parentId &&
          (!parent || parent.start > item.start || parent.end < item.end))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["provisions", index],
          message: "Invalid provision boundary or parent",
        });
      }
      seen.set(item.id, item);
    }
  },
);

export const knowledgeCreate = z.object({
  draft: knowledgeDraft,
  originalText: sourceText,
});
export const knowledgeUpdate = z.object({
  draft: knowledgeDraft,
  expectedRevision: z.int().positive().max(2147483646),
});
export const knowledgeSummary = knowledgeFields
  .pick({ title: true, category: true, language: true })
  .extend({ id: z.uuid(), revision: z.int().positive() });
export const knowledgeVersion = z.object({
  id: z.uuid(),
  revision: z.int().positive(),
  originalText: z.string(),
  draft: knowledgeDraft,
});
