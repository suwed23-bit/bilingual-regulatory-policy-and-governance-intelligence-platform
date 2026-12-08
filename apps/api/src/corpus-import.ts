import { z } from "zod";
import {
  corpusDomainSchema,
  corpusOriginSchema,
  corpusEntrySchema,
} from "../../../packages/contracts/src/index.js";

export const importSchema = z.strictObject({
  data: z.string().min(1).max(100_000),
  format: z.enum(["csv", "jsonl"]),
  consent: z.string().min(1).max(600),
  sourceId: z.uuid(),
  origin: corpusOriginSchema,
  reference: z.boolean(),
  commit: z.boolean(),
});
const rowSchema = z.strictObject({
  en: z.string(),
  dv: z.string(),
  anchor: z.string(),
  domain: corpusDomainSchema,
});
const names = ["en", "dv", "anchor", "domain"] as const;

function csv(data: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < data.length; i++) {
    const char = data[i];
    if (quoted) {
      if (char === '"' && data[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else value += char;
    } else if (char === "," || char === "\n" || char === "\r") {
      row.push(value);
      value = "";
      closed = false;
      if (char !== ",") {
        if (char === "\r" && data[i + 1] === "\n") i++;
        rows.push(row);
        row = [];
      }
      if (rows.length > 51 || row.length > 4)
        throw new Error("CSV limits exceeded");
    } else if (char === '"' && !value && !closed) quoted = true;
    else if (closed || char === '"') throw new Error("Invalid CSV");
    else value += char;
  }
  if (quoted) throw new Error("Unclosed CSV field");
  if (row.length || value || closed) rows.push([...row, value]);
  const header = rows.shift();
  if (header?.join(",") !== names.join(","))
    throw new Error("Required columns: en,dv,anchor,domain");
  return rows.map((fields) =>
    fields.length === 4
      ? Object.fromEntries(names.map((name, i) => [name, fields[i]]))
      : null,
  );
}

export function parseCorpusImport(input: z.infer<typeof importSchema>) {
  const data = input.data.replace(/^\uFEFF/, "");
  const raw: unknown[] =
    input.format === "csv"
      ? csv(data)
      : data
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            try {
              return JSON.parse(line);
            } catch {
              return null;
            }
          });
  if (!raw.length || raw.length > 50)
    throw new Error("Import requires 1–50 rows");
  return raw.map((item, index) => {
    const row = rowSchema.safeParse(item);
    const parsed = row.success
      ? corpusEntrySchema.safeParse({
          sourceId: input.sourceId,
          origin: input.origin,
          reference: input.reference,
          kind: "pair",
          content: {
            ...row.data,
            meaning: "",
            variants: "",
            entitiesEn: [],
            entitiesDv: [],
            alignment: 0,
            consent: input.consent,
          },
        })
      : undefined;
    return { row: index + 1, entry: parsed?.data ?? null };
  });
}
