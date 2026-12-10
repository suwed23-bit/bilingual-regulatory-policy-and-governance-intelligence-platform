import { z } from "zod";

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine(
      (value) =>
        value.trim().length > 0 &&
        !/[\u0000\ufffd]/u.test(value) &&
        value.isWellFormed(),
    );
const https = z
  .url({ protocol: /^https$/ })
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password;
  })
  .pipe(z.string().max(1000));

export const corpusRoleSchema = z.enum([
  "contributor",
  "reviewer",
  "rights",
  "admin",
  "evaluator",
]);
export const corpusDomainSchema = z.enum(["legal", "general"]);
export const corpusOriginSchema = z.enum(["human", "machine", "synthetic"]);
export const corpusStatusSchema = z.enum([
  "draft",
  "submitted",
  "reviewed",
  "rejected",
  "owner-checked",
]);
export const corpusRightsStatusSchema = z.enum([
  "pending",
  "approved",
  "denied",
  "revoked",
]);

export const corpusSourceSchema = z
  .strictObject({
    title: text(200),
    publisher: text(200),
    provenance: text(1200),
    material: z.enum(["original", "public"]),
    url: https.optional(),
    document: text(200),
    version: text(120),
    family: text(200),
    retrieved: z.iso.date(),
    sourceLicense: text(200),
    targetLicense: text(200),
    attribution: text(400),
  })
  .refine((source) => source.material !== "public" || !!source.url, {
    path: ["url"],
  });

export const corpusPermissionSchema = z.strictObject({
  training: z.boolean(),
  evaluation: z.boolean(),
  commercial: z.boolean(),
  redistribution: z.boolean(),
});

export const corpusRightsInputSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  status: z.enum(["approved", "denied", "revoked"]),
  evidence: text(600),
  permissions: corpusPermissionSchema,
});

export const corpusRightsSchema = corpusRightsInputSchema.refine(
  (decision) =>
    decision.status !== "approved" ||
    (decision.permissions.commercial &&
      (decision.permissions.training || decision.permissions.evaluation)),
);

export const corpusContentSchema = z.strictObject({
  en: text(2000),
  dv: text(2000),
  anchor: text(160),
  domain: corpusDomainSchema,
  meaning: z.string().max(1000),
  variants: z.string().max(1000),
  entitiesEn: z.array(text(100)).max(15),
  entitiesDv: z.array(text(100)).max(15),
  consent: text(600),
  alignment: z.number().min(0).max(1),
});
export const corpusEntrySchema = z
  .strictObject({
    sourceId: z.uuid(),
    kind: z.enum(["pair", "term"]),
    origin: corpusOriginSchema,
    reference: z.boolean(),
    content: corpusContentSchema,
  })
  .refine(
    (entry) =>
      !entry.reference || (entry.kind === "pair" && entry.origin === "human"),
  );

export const corpusOverviewSchema = z.strictObject({
  mode: z.enum(["organization", "personal"]),
  roles: z.array(corpusRoleSchema),
  user: z.uuid(),
  sources: z.array(
    z.strictObject({
      id: z.uuid(),
      creator_id: z.uuid(),
      metadata: corpusSourceSchema,
      rights_status: corpusRightsStatusSchema,
      rights_revision: z.number().int(),
    }),
  ),
  counts: z.record(z.string(), z.number().int().nonnegative()),
});
export const corpusEntryViewSchema = z.strictObject({
  id: z.uuid(),
  source_id: z.uuid(),
  creator_id: z.uuid(),
  kind: z.enum(["pair", "term"]),
  origin: corpusOriginSchema,
  reference: z.boolean(),
  revision: z.number().int(),
  status: corpusStatusSchema,
  reviewer_id: z.uuid().nullable(),
  content: corpusContentSchema,
});
export const corpusEntriesSchema = z.array(corpusEntryViewSchema);
export const corpusSnapshotListSchema = z.array(
  z.strictObject({
    id: z.uuid(),
    sha256: z.string(),
    created_at: z.string(),
    invalidated_at: z.string().nullable(),
  }),
);
