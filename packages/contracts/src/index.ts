import { z } from "zod";

export const healthSchema = z.strictObject({ status: z.literal("ok") });
export const preferencesSchema = z.strictObject({
  locale: z.enum(["en", "dv"]),
  theme: z.enum(["system", "light", "dark"]),
});
export type Preferences = z.infer<typeof preferencesSchema>;
export const defaultPreferences: Preferences = {
  locale: "en",
  theme: "system",
};

export const workspaceSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["owner", "admin", "editor", "reviewer", "viewer"]),
});
export const workspaceListSchema = z.array(workspaceSchema);
export type Workspace = z.infer<typeof workspaceSchema>;

export const identitySchema = z.strictObject({
  enabled: z.boolean(),
  signedIn: z.boolean(),
});

export const privateDocumentSchema = z.strictObject({
  id: z.uuid(),
  titleEn: z.string(),
  titleDv: z.string(),
  visibility: z.enum(["workspace", "restricted"]),
  ownerId: z.uuid(),
  creatorId: z.uuid(),
  createdAt: z.iso.datetime(),
  version: z
    .strictObject({
      sequence: z.number().int().positive(),
      byteSize: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      createdAt: z.iso.datetime(),
    })
    .nullable(),
});

export const privateDocumentListSchema = z.array(privateDocumentSchema);

export const extractedAnchorSchema = z.strictObject({
  kind: z.enum(["page", "line"]),
  number: z.number().int().positive(),
  text: z.string(),
});

export const ingestionStatusSchema = z.enum([
  "queued",
  "processing",
  "ready",
  "needs_ocr",
  "failed",
]);

export const ingestionJobSchema = z.strictObject({
  documentId: z.uuid(),
  status: ingestionStatusSchema,
  version: z.number().int().positive().nullable(),
  anchors: z.array(extractedAnchorSchema).nullable(),
});

export const translationLanguageSchema = z.enum(["en", "dv"]);
export const translationDraftSchema = z.strictObject({
  status: z.enum(["queued", "processing", "ready", "failed"]),
  revision: z.number().int().nonnegative(),
  text: z.string().nullable(),
  model: z.string().nullable(),
  reviewed: z.boolean(),
});

export * from "./corpus.js";

export * from "./legal.js";

export * from "./connections.js";
