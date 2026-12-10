import { z } from "zod";

const positive = z.number().int().positive().max(2147483647);
export const connectionRelation = z.enum(["implements", "refers_to"]);
export const legalReference = z.strictObject({
  kind: z.literal("provision"),
  documentId: z.uuid(),
  sequence: positive,
  provisionId: z.uuid(),
  revision: positive,
});
export const policyReference = z
  .strictObject({
    kind: z.literal("passage"),
    documentId: z.uuid(),
    sequence: positive,
    anchorKind: z.enum(["page", "line"]),
    anchorNumber: positive,
    start: z.number().int().nonnegative().max(1000000),
    end: positive.max(1000000),
  })
  .refine((span) => span.end > span.start && span.end - span.start <= 4000);
export const sourceReference = z.discriminatedUnion("kind", [
  legalReference,
  policyReference,
]);
const rationale = z.string().trim().min(1).max(2000);
export const connectionCreate = z.strictObject({
  legal: legalReference,
  policy: policyReference,
  relation: connectionRelation,
  rationale,
});
export const connectionChange = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("revise"),
    revision: positive,
    rationale,
  }),
  z.strictObject({ action: z.literal("retract"), revision: positive }),
]);
export type ConnectionCreate = z.infer<typeof connectionCreate>;
export type SourceReference = z.infer<typeof sourceReference>;

export interface SourceConnection extends ConnectionCreate {
  id: string;
  revision: number;
  policyTitle: string;
  legalTitle: string;
  legalNumber: string;
  passage: string;
  policyStale: boolean;
  legalStale: boolean;
}
