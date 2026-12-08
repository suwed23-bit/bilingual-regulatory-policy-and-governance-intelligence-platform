import type { PoolClient } from "pg";
import type { z } from "zod";
import type {
  provisionChange,
  provisionSpan,
} from "../../../packages/contracts/src/index.js";

type Change = z.infer<typeof provisionChange>;
type Span = z.infer<typeof provisionSpan>;
type Anchor = { kind: Span["kind"]; number: number; text: string };

export class ProvisionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function normalizeLegalSearch(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

export function readSpans(anchors: Anchor[], spans: Span[]) {
  const byKey = new Map(
    anchors.map((a, index) => [`${a.kind}:${a.number}`, { ...a, index }]),
  );
  let previousIndex = -1;
  let previousEnd = 0;
  const text = spans
    .map((span) => {
      const anchor = byKey.get(`${span.kind}:${span.number}`);
      if (
        !anchor ||
        span.end > anchor.text.length ||
        anchor.index < previousIndex ||
        (anchor.index === previousIndex && span.start < previousEnd)
      )
        throw new ProvisionError(422, "INVALID_SOURCE_SPAN");
      previousIndex = anchor.index;
      previousEnd = span.end;
      const excerpt = anchor.text.slice(span.start, span.end);
      if (!excerpt.trim() || !excerpt.isWellFormed())
        throw new ProvisionError(422, "INVALID_SOURCE_SPAN");
      return excerpt;
    })
    .join("\n");
  if (text.length > 20000) throw new ProvisionError(422, "INVALID_SOURCE_SPAN");
  return text;
}

function coverage(spans: Span[]) {
  const ordered = [...spans].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) || a.number - b.number || a.start - b.start,
  );
  const merged: Span[] = [];
  for (const span of ordered) {
    const previous = merged.at(-1);
    if (
      previous?.kind === span.kind &&
      previous.number === span.number &&
      previous.end >= span.start
    )
      previous.end = Math.max(previous.end, span.end);
    else merged.push({ ...span });
  }
  return JSON.stringify(
    merged.map(({ kind, number, start, end }) => [kind, number, start, end]),
  );
}

export function suggestProvisions(anchors: Anchor[]) {
  return anchors
    .flatMap((anchor) => {
      const suggestions = [];
      for (const match of anchor.text.matchAll(
        /^(?:[ \t]*)(?:(Schedule[ \t]+\p{Nd}+)|((?:\p{Nd}+[.)]|\([a-zހ-ޥ]\))))[ \t]+[^\n]+/gimu,
      )) {
        const number = match[1] ?? match[2]!;
        suggestions.push({
          number,
          kind: match[1]
            ? "schedule"
            : number.startsWith("(")
              ? "subsection"
              : "section",
          spans: [
            {
              kind: anchor.kind,
              number: anchor.number,
              start: match.index,
              end: match.index + match[0].length,
            },
          ],
        });
        if (suggestions.length >= 50) break;
      }
      return suggestions;
    })
    .slice(0, 100);
}

export async function applyProvisionChange(
  db: PoolClient,
  workspace: string,
  doc: string,
  sequence: number,
  actor: string,
  anchors: Anchor[],
  change: Change,
) {
  const root = [workspace, doc];
  const beforeIds = change.before.map((item) => item.id);
  const originalSpans: Span[] = [];
  for (const item of change.before) {
    const result = await db.query<{ spans: Span[] }>(
      `SELECT v.spans FROM provisions p JOIN provision_versions v
       ON (v.workspace_id,v.document_id,v.provision_id,v.revision)=(p.workspace_id,p.document_id,p.id,p.current_revision)
       WHERE (p.workspace_id,p.document_id,p.id,p.current_revision,v.document_sequence)=($1,$2,$3,$4,$5)
       AND v.state <> 'superseded'`,
      [...root, item.id, item.revision, sequence],
    );
    if (!result.rowCount) throw new ProvisionError(409, "STALE_PROVISION");
    originalSpans.push(...result.rows[0]!.spans);
  }
  const quota = await db.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM provision_versions WHERE workspace_id=$1 AND document_id=$2",
    root,
  );
  if (quota.rows[0]!.count + change.drafts.length + change.before.length > 2000)
    throw new ProvisionError(409, "PROVISION_LIMIT");
  if (change.action === "split" || change.action === "merge") {
    const nextSpans = change.drafts.flatMap((item) => item.spans);
    if (coverage(originalSpans) !== coverage(nextSpans))
      throw new ProvisionError(422, "SOURCE_COVERAGE_CHANGED");
    if (
      change.action === "split" &&
      nextSpans.some((a, index) =>
        nextSpans
          .slice(index + 1)
          .some(
            (b) =>
              a.kind === b.kind &&
              a.number === b.number &&
              a.start < b.end &&
              b.start < a.end,
          ),
      )
    )
      throw new ProvisionError(422, "OVERLAPPING_SPLIT");
    const children = await db.query(
      `SELECT 1 FROM provision_versions v JOIN provisions p ON
       (p.workspace_id,p.document_id,p.id,p.current_revision)=(v.workspace_id,v.document_id,v.provision_id,v.revision)
       WHERE v.workspace_id=$1 AND v.document_id=$2 AND v.parent_id=ANY($3::uuid[])
       AND v.state <> 'superseded' LIMIT 1`,
      [...root, beforeIds],
    );
    if (children.rowCount)
      throw new ProvisionError(409, "REASSIGN_CHILDREN_FIRST");
  }

  const created = [];
  for (const draft of change.drafts) {
    if (draft.parent) {
      const result = await db.query(
        `WITH RECURSIVE ancestors AS (
           SELECT v.provision_id,v.parent_id,v.parent_revision
           FROM provision_versions v JOIN provisions p ON
            (p.workspace_id,p.document_id,p.id,p.current_revision)=(v.workspace_id,v.document_id,v.provision_id,v.revision)
           WHERE (v.workspace_id,v.document_id,v.document_sequence,v.provision_id,v.revision)=($1,$2,$3,$4,$5)
             AND v.state <> 'superseded'
           UNION
           SELECT v.provision_id,v.parent_id,v.parent_revision FROM provision_versions v JOIN provisions p
           ON (p.workspace_id,p.document_id,p.id,p.current_revision)=(v.workspace_id,v.document_id,v.provision_id,v.revision)
           JOIN ancestors a ON v.provision_id=a.parent_id
           WHERE (v.workspace_id,v.document_id,v.document_sequence)=($1,$2,$3)
         ) SELECT provision_id FROM ancestors`,
        [...root, sequence, draft.parent.id, draft.parent.revision],
      );
      if (
        !result.rowCount ||
        result.rows.some((row) => beforeIds.includes(row.provision_id))
      )
        throw new ProvisionError(422, "INVALID_PARENT");
    }
    const source = readSpans(anchors, draft.spans);
    const prior = change.action === "revise" ? change.before[0] : undefined;
    const id =
      prior?.id ??
      (
        await db.query<{ id: string }>(
          "INSERT INTO provisions (workspace_id,document_id) VALUES ($1,$2) RETURNING id",
          root,
        )
      ).rows[0]!.id;
    const revision = prior ? prior.revision + 1 : 1;
    await db.query(
      `INSERT INTO provision_versions (workspace_id,document_id,provision_id,revision,document_sequence,
       parent_id,parent_revision,number,sort_order,kind,spans,source_text,corrected_text,search_text,state,actor_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        ...root,
        id,
        revision,
        sequence,
        draft.parent?.id ?? null,
        draft.parent?.revision ?? null,
        draft.number,
        draft.order,
        draft.kind,
        JSON.stringify(draft.spans),
        source,
        draft.correction,
        normalizeLegalSearch(draft.correction ?? source),
        draft.reviewed ? "reviewed" : "uncertain",
        actor,
      ],
    );
    if (prior)
      await db.query(
        "UPDATE provisions SET current_revision=$4 WHERE (workspace_id,document_id,id)=($1,$2,$3)",
        [...root, id, revision],
      );
    for (const item of change.before)
      await db.query(
        "INSERT INTO provision_lineage VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [...root, item.id, item.revision, id, revision, change.action],
      );
    created.push({ id, revision });
  }
  if (change.action === "split" || change.action === "merge") {
    for (const item of change.before) {
      const next = item.revision + 1;
      await db.query(
        `INSERT INTO provision_versions (workspace_id,document_id,provision_id,revision,document_sequence,
        parent_id,parent_revision,number,sort_order,kind,spans,source_text,corrected_text,search_text,state,actor_id)
        SELECT workspace_id,document_id,provision_id,$5,document_sequence,parent_id,parent_revision,number,sort_order,kind,
        spans,source_text,corrected_text,search_text,'superseded',$6
        FROM provision_versions WHERE (workspace_id,document_id,provision_id,revision)=($1,$2,$3,$4)`,
        [...root, item.id, item.revision, next, actor],
      );
      await db.query(
        "UPDATE provisions SET current_revision=$4 WHERE (workspace_id,document_id,id)=($1,$2,$3)",
        [...root, item.id, next],
      );
    }
  }
  return created;
}
