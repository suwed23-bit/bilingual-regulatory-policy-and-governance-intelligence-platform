import { ConnectionsPanel } from "./connections.js";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { z } from "zod";
import type {
  provisionChange,
  provisionSpan,
} from "../../../packages/contracts/src/index.js";
import {
  LegalState,
  legalPost,
  legalRequest,
  legalText,
  SourceDetails,
  useLegalQuery,
} from "./legal-library.js";
import type { Label, LegalProps, Source } from "./legal-library.js";

type Change = z.infer<typeof provisionChange>;
type Draft = Change["drafts"][number];
type Span = z.infer<typeof provisionSpan>;
type Anchor = { kind: Span["kind"]; number: number; text: string };
type Tree = {
  id: string;
  revision: number;
  number: string;
  kind: Draft["kind"];
  parent_id: string | null;
  parent_revision: number | null;
  sort_order: number;
  state: string;
};
type Detail = {
  metadata: Source;
  sha256: string;
  original_export: boolean;
  status: string;
  anchors: Anchor[];
  suggestions: { number: string; kind: Draft["kind"]; spans: Span[] }[];
  tree: Tree[];
};
type Exact = {
  metadata: Source;
  document_sequence: number;
  provision_id: string;
  revision: number;
  current_revision: number;
  number: string;
  kind: Draft["kind"];
  sort_order: number;
  parent_id: string | null;
  parent_revision: number | null;
  state: string;
  spans: Span[];
  source_text: string;
  successors: { id: string; revision: number; action: string }[];
  corrected_text: string | null;
};
type Hit = {
  document_id: string;
  document_sequence: number;
  provision_id: string;
  revision: number;
  number: string;
  title: string;
  excerpt: string;
};

function defaultDraft(): Draft {
  return {
    number: "",
    kind: "section",
    order: 0,
    parent: null,
    spans: [],
    correction: null,
    reviewed: false,
  };
}
const exactPath = (
  doc: string,
  sequence: string | number,
  id: string,
  revision: string | number,
) => `/clause-explorer/${doc}/versions/${sequence}/${id}/${revision}`;

export function ClauseExplorer({ workspace, locale }: LegalProps) {
  const t = legalText(locale);
  const { documentId, sequence, provisionId, revision } = useParams();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [after, setAfter] = useState("");
  const base = `/api/v1/workspaces/${workspace.id}/legal`;
  const gate = useLegalQuery(`${base}/sources`);
  const hits = useLegalQuery<{ items: Hit[]; next: string | null }>(
    search
      ? `${base}/search?${new URLSearchParams({ q: search, ...(after ? { after } : {}) })}`
      : "",
  );
  return (
    <section className="legal-page">
      <h1>{t("Clause Explorer", "މާއްދާތައް")}</h1>
      <LegalState t={t} loading={!gate}>
        {gate?.value !== undefined ? (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setAfter("");
                setSearch(query.trim());
              }}
            >
              <label>
                {t("Search reviewed provisions", "ބަލާފައިވާ މާއްދާތައް ހޯދާ")}
                <input
                  type="search"
                  value={query}
                  maxLength={120}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <button className="workspace-action">{t("Search", "ހޯދާ")}</button>
            </form>
            {search && (
              <LegalState t={t} loading={!hits}>
                {hits?.value && (
                  <>
                    {hits.value.items.length === 0 && (
                      <p>
                        {t("No matching reviewed provisions.", "ގުޅޭ މާއްދާއެއް ނެތް.")}
                      </p>
                    )}
                    <ul>
                      {hits.value.items.map((item) => (
                        <li key={item.provision_id}>
                          <Link
                            to={exactPath(
                              item.document_id,
                              item.document_sequence,
                              item.provision_id,
                              item.revision,
                            )}
                          >
                            <bdi>{item.title}</bdi> · <bdi>{item.number}</bdi>
                          </Link>
                          <p dir="auto">{item.excerpt}</p>
                        </li>
                      ))}
                    </ul>
                    {hits.value.next && (
                      <button
                        className="workspace-action"
                        onClick={() => setAfter(hits.value!.next!)}
                      >
                        {t("Next results", "ދެން ނަތީޖާތައް")}
                      </button>
                    )}
                  </>
                )}
              </LegalState>
            )}
            {documentId && sequence ? (
              <Review
                key={`${documentId}:${sequence}:${provisionId}:${revision}`}
                base={base}
                workspaceId={workspace.id}
                doc={documentId}
                sequence={sequence}
                provisionId={provisionId}
                revision={revision}
                t={t}
              />
            ) : (
              <Link to="/legal-library">
                {t("Choose an instrument in Legal Library", "ޤާނޫނީ ލައިބްރަރީން ޚިޔާރުކުރޭ")}
              </Link>
            )}
          </>
        ) : undefined}
      </LegalState>
    </section>
  );
}

function Review({
  base,
  workspaceId,
  doc,
  sequence,
  provisionId,
  revision,
  t,
}: {
  base: string;
  workspaceId: string;
  doc: string;
  sequence: string;
  provisionId?: string;
  revision?: string;
  t: Label;
}) {
  const navigate = useNavigate();
  const [reload, refresh] = useState(0);
  const [edit, setEdit] = useState<Change>();
  const [selected, setSelected] = useState<Tree[]>([]);
  const [anchorIndex, setAnchorIndex] = useState(0);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const versionPath = `${base}/instruments/${doc}/versions/${sequence}`;
  const detail = useLegalQuery<Detail>(versionPath, reload);
  const exact = useLegalQuery<Exact>(
    provisionId && revision
      ? `${base}/instruments/${doc}/provision-versions/${provisionId}/${revision}`
      : "",
    reload,
  );
  if (!detail?.value) return <LegalState t={t} loading={!detail} />;
  const data = detail.value;
  const byId = new Map(data.tree.map((row) => [row.id, row]));
  const children = new Map<string | null, Tree[]>();
  for (const row of data.tree) {
    const parent =
      row.parent_id && byId.has(row.parent_id) ? row.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  function tree(parent: string | null): React.ReactNode {
    const rows = children.get(parent);
    if (!rows?.length) return null;
    return (
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <label className="check">
              <input
                type="checkbox"
                checked={selected.some((item) => item.id === row.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, row]
                      : selected.filter((item) => item.id !== row.id),
                  )
                }
              />
              {t("Select for merge", "އެއްކުރުމަށް ހޮވާ")} <bdi>{row.number}</bdi>
            </label>
            <Link to={exactPath(doc, sequence, row.id, row.revision)}>
              <bdi>{row.number}</bdi>
            </Link>
            {" · "}
            {row.state === "reviewed"
              ? t("Reviewed", "ބަލާފައި")
              : t("Needs review", "ބަލަންޖެހޭ")}
            {tree(row.id)}
          </li>
        ))}
      </ul>
    );
  }
  const anchor = data.anchors[anchorIndex];
  const pinned = exact?.value;
  const matching =
    pinned?.document_sequence === Number(sequence) ? pinned : undefined;
  function fromExact(item: Exact): Draft {
    const currentParent = item.parent_id ? byId.get(item.parent_id) : undefined;
    return {
      number: item.number,
      kind: item.kind,
      order: item.sort_order,
      parent: currentParent
        ? { id: currentParent.id, revision: currentParent.revision }
        : null,
      spans: item.spans,
      correction: item.corrected_text,
      reviewed: item.state === "reviewed",
    };
  }
  async function save() {
    if (!edit || busy) return;
    setBusy(true);
    setError(false);
    try {
      const result = await legalRequest<{
        revisions: { id: string; revision: number }[];
      }>(`${versionPath}/provisions/revisions`, undefined, legalPost(edit));
      const next = result.revisions[0]!;
      setEdit(undefined);
      setSelected([]);
      refresh((value) => value + 1);
      navigate(exactPath(doc, sequence, next.id, next.revision));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>
        <bdi>{data.metadata.title}</bdi>
      </h2>
      <div className="action-row">
        <Link to={`/legal-library/${doc}`}>
          {t("Instrument details", "ޤާނޫނުގެ ތަފްސީލު")}
        </Link>
        {data.original_export && (
          <a href={`${versionPath}/original`}>
            {t("Download exact original", "އަސްލު ޑައުންލޯޑުކުރޭ")}
          </a>
        )}
      </div>
      <details>
        <summary>{t("Source metadata and checksum", "މަސްދަރުގެ ތަފްސީލު")}</summary>
        <SourceDetails source={data.metadata} t={t} />
        <p>
          <code dir="ltr">{data.sha256}</code>
        </p>
      </details>
      <div className="legal-columns">
        <section>
          <h3>{t("Provision hierarchy", "މާއްދާތަކުގެ ތަރުތީބު")}</h3>
          {tree(null) ?? <p>{t("No recorded provisions.", "މާއްދާ ލިބިފައެއް ނެތް.")}</p>}
          {selected.length >= 2 && selected.length <= 8 && (
            <button
              className="workspace-action"
              onClick={() =>
                setEdit({
                  action: "merge",
                  before: selected.map(({ id, revision }) => ({
                    id,
                    revision,
                  })),
                  drafts: [defaultDraft()],
                })
              }
            >
              {t("Merge selected provisions", "ހޮވާފައިވާ މާއްދާތައް އެއްކުރޭ")}
            </button>
          )}
        </section>
        <section>
          <h3>{t("Extracted source", "ނެގިފައިވާ ލިޔުން")}</h3>
          {anchor && (
            <>
              <label>
                {t("Source anchor", "މަސްދަރުގެ މަގާމު")}
                <select
                  value={anchorIndex}
                  onChange={(event) =>
                    setAnchorIndex(Number(event.target.value))
                  }
                >
                  {data.anchors.map((item, index) => (
                    <option key={index} value={index}>
                      {item.kind === "page"
                        ? t("Page", "ޞަފްޙާ")
                        : t("Line", "ފޮޅުވަތް")}{" "}
                      {item.number}
                    </option>
                  ))}
                </select>
              </label>
              <pre
                dir={data.metadata.language === "dv" ? "rtl" : "ltr"}
                lang={data.metadata.language}
              >
                {anchor.text}
              </pre>
            </>
          )}
          {data.status === "ready" && (
            <button
              className="workspace-action"
              onClick={() =>
                setEdit({
                  action: "create",
                  before: [],
                  drafts: [
                    {
                      ...defaultDraft(),
                      spans: anchor?.text.trim()
                        ? [
                            {
                              kind: anchor.kind,
                              number: anchor.number,
                              start: 0,
                              end: anchor.text.length,
                            },
                          ]
                        : [],
                    },
                  ],
                })
              }
            >
              {t("Add provision", "މާއްދާ އިތުރުކުރޭ")}
            </button>
          )}
          {data.status === "ready" && data.suggestions.length > 0 && (
            <details>
              <summary>
                {t(
                  "Suggested boundaries · check against original",
                  "އަސްލާ އަޅާކިޔާ ހަމަތައް ބަލާ",
                )}
              </summary>
              <ul>
                {data.suggestions.map((suggestion, index) => (
                  <li key={index}>
                    <button
                      className="workspace-action"
                      onClick={() =>
                        setEdit({
                          action: "create",
                          before: [],
                          drafts: [
                            { ...defaultDraft(), ...suggestion, order: index },
                          ],
                        })
                      }
                    >
                      <bdi>{suggestion.number}</bdi> ·{" "}
                      {suggestion.spans[0]?.number}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>
      {provisionId && (
        <section>
          <h3 data-exact-provision>
            {t("Exact provision revision", "މާއްދާގެ އިސްދާރު")}
          </h3>
          <LegalState t={t} loading={!exact}>
            {matching && (
              <>
                <p>
                  <bdi>{matching.number}</bdi> · {t("Revision", "އިސްދާރު")}{" "}
                  {matching.revision}
                </p>
                <p>
                  {matching.state === "reviewed"
                    ? t("Reviewed", "ބަލާފައި")
                    : matching.state === "superseded"
                      ? t("Superseded", "ބަދަލުވެފައި")
                      : t("Needs review", "ބަލަންޖެހޭ")}
                </p>
                {matching.revision !== matching.current_revision && (
                  <p>
                    {t("A newer revision exists.", "އާ އިސްދާރެއް އެބައޮތް.")}{" "}
                    <Link
                      to={exactPath(
                        doc,
                        sequence,
                        matching.provision_id,
                        matching.current_revision,
                      )}
                    >
                      {t("Open current revision", "އާ އިސްދާރު")}
                    </Link>
                  </p>
                )}
                <ConnectionsPanel
                  key={`${doc}:${matching.provision_id}:${matching.revision}`}
                  workspaceId={workspaceId}
                  documentId={doc}
                  legal={{
                    kind: "provision",
                    documentId: doc,
                    sequence: matching.document_sequence,
                    provisionId: matching.provision_id,
                    revision: matching.revision,
                  }}
                  canCreate={matching.state === "reviewed"}
                  t={t}
                />
                {matching.successors.length > 0 && (
                  <details>
                    <summary>{t("Revision lineage", "އިސްދާރުގެ ތާރީޚު")}</summary>
                    <ul>
                      {matching.successors.map((next) => (
                        <li key={`${next.id}:${next.revision}`}>
                          <Link
                            to={exactPath(
                              doc,
                              sequence,
                              next.id,
                              next.revision,
                            )}
                          >
                            {t("Open successor", "ފަހުގެ އިސްދާރު")} · {next.revision}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <ul>
                  {matching.spans.map((span, index) => (
                    <li key={index}>
                      <button
                        className="workspace-action"
                        onClick={() =>
                          setAnchorIndex(
                            data.anchors.findIndex(
                              (item) =>
                                item.kind === span.kind &&
                                item.number === span.number,
                            ),
                          )
                        }
                      >
                        {span.kind === "page"
                          ? t("Show page", "ޞަފްޙާ")
                          : t("Show line", "ފޮޅުވަތް")}{" "}
                        {span.number}
                      </button>
                    </li>
                  ))}
                </ul>
                <pre dir={data.metadata.language === "dv" ? "rtl" : "ltr"}>
                  {matching.source_text}
                </pre>
                {matching.corrected_text && (
                  <>
                    <h4>{t("Recorded correction", "އިސްލާހު")}</h4>
                    <pre dir="auto">{matching.corrected_text}</pre>
                  </>
                )}
                {matching.revision === matching.current_revision &&
                  matching.state !== "superseded" && (
                    <div className="action-row">
                      <button
                        className="workspace-action"
                        onClick={() =>
                          setEdit({
                            action: "revise",
                            before: [
                              {
                                id: matching.provision_id,
                                revision: matching.revision,
                              },
                            ],
                            drafts: [fromExact(matching)],
                          })
                        }
                      >
                        {t("Revise provision", "މާއްދާ އިސްލާހުކުރޭ")}
                      </button>
                      <button
                        className="workspace-action"
                        onClick={() =>
                          setEdit({
                            action: "split",
                            before: [
                              {
                                id: matching.provision_id,
                                revision: matching.revision,
                              },
                            ],
                            drafts: [
                              {
                                ...fromExact(matching),
                                reviewed: false,
                                correction: null,
                              },
                              defaultDraft(),
                            ],
                          })
                        }
                      >
                        {t("Split provision", "މާއްދާ ބައިކުރޭ")}
                      </button>
                    </div>
                  )}
              </>
            )}
          </LegalState>
        </section>
      )}
      {edit && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="legal-editor"
        >
          <h3>
            {
              {
                create: t("Add provision", "މާއްދާ އިތުރުކުރޭ"),
                revise: t("Revise provision", "މާއްދާ އިސްލާހުކުރޭ"),
                split: t("Split provision", "މާއްދާ ބައިކުރޭ"),
                merge: t("Merge provisions", "މާއްދާތައް އެއްކުރޭ"),
              }[edit.action]
            }
          </h3>
          {error && (
            <p role="alert">
              {t(
                "Could not save. Check anchors, parent and current revisions.",
                "ސޭވްނުކުރެވުނު. މަސްދަރު ބައްލަވާ.",
              )}
            </p>
          )}
          {edit.drafts.map((draft, index) => (
            <DraftFields
              key={index}
              draft={draft}
              data={data}
              t={t}
              change={(updated) =>
                setEdit({
                  ...edit,
                  drafts: edit.drafts.map((item, i) =>
                    i === index ? updated : item,
                  ),
                })
              }
            />
          ))}
          <div className="action-row">
            <button className="workspace-action" disabled={busy}>
              {t("Save revision", "އިސްދާރު ސޭވްކުރޭ")}
            </button>
            <button
              className="workspace-action"
              type="button"
              onClick={() => {
                setEdit(undefined);
                setError(false);
              }}
            >
              {t("Cancel", "ކެންސަލް")}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

function DraftFields({
  draft,
  data,
  t,
  change,
}: {
  draft: Draft;
  data: Detail;
  t: Label;
  change: (draft: Draft) => void;
}) {
  const update = (value: Partial<Draft>) => change({ ...draft, ...value });
  function updateSpan(index: number, span: Span) {
    update({
      spans: draft.spans.map((item, i) => (i === index ? span : item)),
    });
  }
  return (
    <fieldset className="legal-form">
      <legend>{t("Provision data", "މާއްދާގެ ތަފްސީލު")}</legend>
      <label>
        {t("Provision number", "މާއްދާ ނަންބަރު")}
        <input
          required
          maxLength={240}
          value={draft.number}
          dir="auto"
          onChange={(event) => update({ number: event.target.value })}
        />
      </label>
      <label>
        {t("Kind", "ބާވަތް")}
        <select
          value={draft.kind}
          onChange={(event) =>
            update({ kind: event.target.value as Draft["kind"] })
          }
        >
          <option value="section">{t("Section", "މާއްދާ")}</option>
          <option value="subsection">{t("Subsection", "މާއްދާގެ ބައި")}</option>
          <option value="schedule">{t("Schedule", "ޖަދުވަލު")}</option>
        </select>
      </label>
      <label>
        {t("Order", "ތަރުތީބު")}
        <input
          type="number"
          min={0}
          max={10000}
          required
          value={draft.order}
          onChange={(event) => update({ order: Number(event.target.value) })}
        />
      </label>
      <label>
        {t("Parent provision", "މައި މާއްދާ")}
        <select
          value={draft.parent?.id ?? ""}
          onChange={(event) => {
            const row = data.tree.find(
              (item) => item.id === event.target.value,
            );
            update({
              parent: row ? { id: row.id, revision: row.revision } : null,
            });
          }}
        >
          <option value="">{t("None", "ނެތް")}</option>
          {data.tree.map((row) => (
            <option value={row.id} key={row.id}>
              {row.number}
            </option>
          ))}
        </select>
      </label>
      {draft.spans.map((span, index) => {
        const anchorIndex = data.anchors.findIndex(
          (anchor) =>
            anchor.kind === span.kind && anchor.number === span.number,
        );
        return (
          <fieldset key={index}>
            <legend>
              {t("Source span", "މަސްދަރުގެ ބައި")} {index + 1}
            </legend>
            <label>
              {t("Page or line", "ޞަފްޙާ ނުވަތަ ފޮޅުވަތް")}
              <select
                value={anchorIndex}
                onChange={(event) => {
                  const selected = data.anchors[Number(event.target.value)]!;
                  updateSpan(index, {
                    kind: selected.kind,
                    number: selected.number,
                    start: 0,
                    end: selected.text.length,
                  });
                }}
              >
                {data.anchors.map((anchor, i) => (
                  <option key={i} value={i} disabled={!anchor.text.trim()}>
                    {anchor.kind === "page"
                      ? t("Page", "ޞަފްޙާ")
                      : t("Line", "ފޮޅުވަތް")}{" "}
                    {anchor.number}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Start offset", "ފެށޭ ތަން")}
              <input
                type="number"
                min={0}
                max={span.end - 1}
                required
                value={span.start}
                onChange={(event) =>
                  updateSpan(index, {
                    ...span,
                    start: Number(event.target.value),
                  })
                }
              />
            </label>
            <label>
              {t("End offset", "ނިމޭ ތަން")}
              <input
                type="number"
                min={span.start + 1}
                max={data.anchors[anchorIndex]?.text.length}
                required
                value={span.end}
                onChange={(event) =>
                  updateSpan(index, {
                    ...span,
                    end: Number(event.target.value),
                  })
                }
              />
            </label>
            <pre dir="auto">
              {data.anchors[anchorIndex]?.text.slice(span.start, span.end)}
            </pre>
            <button
              className="workspace-action"
              type="button"
              onClick={() =>
                update({ spans: draft.spans.filter((_, i) => i !== index) })
              }
            >
              {t("Remove span", "ބައި އުނިކުރޭ")}
            </button>
          </fieldset>
        );
      })}
      {draft.spans.length < 40 && (
        <button
          className="workspace-action"
          type="button"
          onClick={() => {
            const anchor = data.anchors.find((item) => item.text.trim());
            if (anchor)
              update({
                spans: [
                  ...draft.spans,
                  {
                    kind: anchor.kind,
                    number: anchor.number,
                    start: 0,
                    end: anchor.text.length,
                  },
                ],
              });
          }}
        >
          {t("Add source span", "މަސްދަރުގެ ބައި އިތުރުކުރޭ")}
        </button>
      )}
      <label>
        {t("Correction", "އިސްލާހު")}
        <textarea
          value={draft.correction ?? ""}
          maxLength={20000}
          dir="auto"
          onChange={(event) =>
            update({ correction: event.target.value || null })
          }
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={draft.reviewed}
          onChange={(event) => update({ reviewed: event.target.checked })}
        />
        {t("I checked this provision against the original", "މި މާއްދާ އަސްލާ އަޅާކިޔައިފީ")}
      </label>
    </fieldset>
  );
}
