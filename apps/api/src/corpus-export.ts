import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { z } from "zod";
import type {
  corpusEntryViewSchema,
  corpusRightsSchema,
  corpusSourceSchema,
} from "../../../packages/contracts/src/index.js";

export type ExportRow = z.infer<typeof corpusEntryViewSchema> & {
  metadata: z.infer<typeof corpusSourceSchema>;
  rights: z.infer<typeof corpusRightsSchema> & { reviewer: string };
};

const files = [
  "manifest.json",
  "train.jsonl",
  "validation.jsonl",
  "test.jsonl",
  "benchmark.json",
  "quarantine.jsonl",
] as const;

export function corpusDigest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function freezeCorpus(rows: ExportRow[], personal = false) {
  const directory = await mkdtemp(join(tmpdir(), "policybridge-corpus-"));
  try {
    const sources = new Map(
      rows.map((row) => [
        row.source_id,
        {
          id: row.source_id,
          url: row.metadata.url ?? "https://example.invalid/original",
          publisher: row.metadata.publisher,
          status: "approved",
          retrieved: row.metadata.retrieved,
          provenance: row.metadata.provenance,
          dataset_license: row.metadata.targetLicense,
          underlying_license: row.metadata.sourceLicense,
          attribution: row.metadata.attribution,
          reviewer: row.rights.reviewer,
          evidence: row.rights.evidence,
          permissions: row.rights.permissions,
          document_versions: {
            [row.metadata.document]: [row.metadata.version],
          },
        },
      ]),
    );
    const records = rows.map((row) => ({
      source_id: row.source_id,
      document_id: row.metadata.document,
      version: row.metadata.version,
      family: row.metadata.family,
      anchor: row.content.anchor,
      en: row.content.en,
      dv: row.content.dv,
      domain: row.content.domain,
      privacy_review: "cleared",
      alignment: row.content.alignment,
      truncated: false,
      entities: { en: row.content.entitiesEn, dv: row.content.entitiesDv },
      quality: personal
        ? "owner-checked"
        : row.reference
          ? "human-reference"
          : "human-reviewed",
      reviewer: row.reviewer_id,
      reference_approved: row.reference,
    }));
    const input = join(directory, "pairs.jsonl");
    const registry = join(directory, "registry.json");
    const registryJson = JSON.stringify({
      version: 1,
      sources: [...sources.values()],
    });
    const output = join(directory, "snapshot");
    await Promise.all([
      writeFile(
        input,
        records.map((record) => JSON.stringify(record)).join("\n") + "\n",
        { mode: 0o600 },
      ),
      writeFile(registry, registryJson, { mode: 0o600 }),
    ]);
    await promisify(execFile)(
      "python3",
      [
        "-I",
        "-B",
        resolve("language-engine/corpus.py"),
        "build",
        "--registry",
        registry,
        "--input",
        input,
        "--output",
        output,
        personal ? "--personal-experiment" : "--freeze",
        "--max-records",
        "1000",
      ],
      {
        timeout: 20_000,
        maxBuffer: 64_000,
        killSignal: "SIGKILL",
        env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
      },
    );
    const artifactNames = personal
      ? files.filter(
          (name) => name !== "test.jsonl" && name !== "benchmark.json",
        )
      : files;
    const sizes = await Promise.all(
      artifactNames.map((name) => stat(join(output, name))),
    );
    if (sizes.reduce((total, file) => total + file.size, 0) > 6_000_000)
      throw new Error("Snapshot is too large");
    const artifacts = Object.fromEntries(
      await Promise.all(
        artifactNames.map(
          async (name) =>
            [name, await readFile(join(output, name), "utf8")] as const,
        ),
      ),
    );
    const manifest = JSON.parse(artifacts["manifest.json"]!);
    if (!manifest.splits.train || !manifest.splits.validation)
      throw new Error(
        "Snapshot requires separate training and validation families",
      );
    const payload = JSON.stringify({
      version: 1,
      ...(personal ? { mode: "personal-experiment" } : {}),
      artifacts: { ...artifacts, "registry.json": registryJson },
    });
    if (Buffer.byteLength(payload) > 8_388_608)
      throw new Error("Snapshot is too large");
    return { payload, sha256: corpusDigest(payload) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
