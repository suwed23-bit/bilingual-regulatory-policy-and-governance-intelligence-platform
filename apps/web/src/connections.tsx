import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import type {
  ConnectionCreate,
  SourceConnection,
} from "../../../packages/contracts/src/index.js";
import { useLegalQuery, type Label } from "./legal-library.js";

type Legal = ConnectionCreate["legal"];
type Anchor = { kind: "page" | "line"; number: number; text: string };
type Extraction = { version: number | null; anchors: Anchor[] | null };
type PolicyHit = { id: string; titleEn: string; titleDv: string };
type LegalHit = {
  document_id: string;
  document_sequence: number;
  provision_id: string;
  revision: number;
  title: string;
  number: string;
};
type Page<T> = { items: T[]; next: string | null };

function Picker<T>({
  path,
  label,
  format,
  choose,
  t,
}: {
  path: string;
  label: string;
  format: (item: T) => string;
  choose: (item: T) => void;
  t: Label;
}) {
  const [input, setInput] = useState("");
  const [query, search] = useState<{ q: string; after?: string }>();
  const result = useLegalQuery<Page<T>>(
    query
      ? `${path}?q=${encodeURIComponent(query.q)}&after=${query.after ?? ""}`.replace(
          /&after=$/,
          "",
        )
      : "",
    0,
  );
  return (
    <div>
      <label>
        {label}{" "}
        <input
          value={input}
          maxLength={120}
          onChange={(e) => setInput(e.target.value)}
        />
      </label>
      <button type="button" onClick={() => search({ q: input.trim() })}>
        {t("Search", "ހޯދާ")}
      </button>
      {query && !result && <p role="status">{t("Searching…", "ހޯދަނީ…")}</p>}
      {result && !result.value && (
        <p role="alert">{t("Search unavailable.", "ހޯދޭކަށް ނެތް.")}</p>
      )}
      {result?.value?.items.length === 0 && (
        <p role="status">{t("No results.", "ނަތީޖާއެއް ނެތް.")}</p>
      )}
      {result?.value?.items.map((item) => (
        <button
          type="button"
          key={JSON.stringify(item)}
          onClick={() => choose(item)}
        >
          <bdi>{format(item)}</bdi>
        </button>
      ))}
      {result?.value?.next && query && (
        <button
          type="button"
          onClick={() =>
            search({ q: query.q, after: result.value?.next ?? undefined })
          }
        >
          {t("Next results", "ދެން އޮތް ނަތީޖާ")}
        </button>
      )}
    </div>
  );
}

async function post(path: string, body: object) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
}

function ConnectionForm({
  base,
  legal,
  policyId,
  t,
  betterTitle,
  saved,
}: {
  base: string;
  legal?: Legal;
  policyId?: string;
  t: Label;
  betterTitle: (hit: PolicyHit) => string;
  saved: () => void;
}) {
  const [policy, setPolicy] = useState<PolicyHit>();
  const [target, setTarget] = useState<LegalHit>();
  const [anchorIndex, selectAnchor] = useState("");
  const [span, setSpan] = useState<{ start: number; end: number }>();
  const [relation, setRelation] =
    useState<ConnectionCreate["relation"]>("implements");
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const documentId = policyId ?? policy?.id;
  const extraction = useLegalQuery<Extraction>(
    documentId ? `${base}/documents/${documentId}/ingestion` : "",
    0,
  );
  const anchor =
    anchorIndex === ""
      ? undefined
      : extraction?.value?.anchors?.[Number(anchorIndex)];
  const legalTarget =
    legal ??
    (target &&
      ({
        kind: "provision",
        documentId: target.document_id,
        sequence: target.document_sequence,
        provisionId: target.provision_id,
        revision: target.revision,
      } satisfies Legal));
  const version = extraction?.value?.version;
  const excerpt = anchor && span ? anchor.text.slice(span.start, span.end) : "";
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !documentId ||
      !anchor ||
      !span ||
      !legalTarget ||
      !version ||
      !excerpt.trim()
    )
      return;
    setBusy(true);
    setError(undefined);
    try {
      await post(`${base}/connections`, {
        legal: legalTarget,
        policy: {
          kind: "passage",
          documentId,
          sequence: version,
          anchorKind: anchor.kind,
          anchorNumber: anchor.number,
          ...span,
        },
        relation,
        rationale,
      } satisfies ConnectionCreate);
      saved();
    } catch (error) {
      setError(error instanceof Error ? error.message : "");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="connection-form">
      {!policyId && (
        <Picker<PolicyHit>
          path={`${base}/connections/policies`}
          label={t("Policy title", "ސިޔާސަތުގެ ނަން")}
          format={betterTitle}
          choose={(item) => {
            setPolicy(item);
            selectAnchor("");
            setSpan(undefined);
          }}
          t={t}
        />
      )}
      {policy && (
        <p>
          <bdi>{betterTitle(policy)}</bdi>
        </p>
      )}
      {!legal && (
        <Picker<LegalHit>
          path={`${base}/legal/search`}
          label={t("Find a reviewed clause", "ބަލާފައިވާ މާއްދާ ހޯދާ")}
          format={(hit) => `${hit.title} · ${hit.number}`}
          choose={setTarget}
          t={t}
        />
      )}
      {target && (
        <p>
          <bdi>
            {target.title} · {target.number}
          </bdi>
        </p>
      )}
      {extraction?.value?.anchors && (
        <label>
          {t("Page or line", "ޞަފްޙާ ނުވަތަ ފޮޅުވަތް")}
          <select
            value={anchorIndex}
            onChange={(event) => {
              selectAnchor(event.target.value);
              setSpan(undefined);
            }}
          >
            <option value="">{t("Select", "ހޮވާ")}</option>
            {extraction.value.anchors.map(
              (item, index) =>
                item.text.trim() && (
                  <option value={index} key={index}>
                    {item.kind === "page"
                      ? t("Page", "ޞަފްޙާ")
                      : t("Line", "ފޮޅުވަތް")}{" "}
                    {item.number}
                  </option>
                ),
            )}
          </select>
        </label>
      )}
      {anchor && (
        <label>
          {t("Select the exact passage in the text below", "ތިރީގައިވާ ލިޔުމުން ބައި ހޮވާ")}
          <textarea
            readOnly
            dir="auto"
            value={anchor.text}
            rows={5}
            onSelect={(event) => {
              const { selectionStart: start, selectionEnd: end } =
                event.currentTarget;
              if (start !== end) setSpan({ start, end });
            }}
          />
        </label>
      )}
      {excerpt && <blockquote dir="auto">{excerpt}</blockquote>}
      <label>
        {t("Policy relationship to clause", "ސިޔާސަތާއި މާއްދާގެ ގުޅުން")}
        <select
          value={relation}
          onChange={(event) =>
            setRelation(
              event.target.value === "implements" ? "implements" : "refers_to",
            )
          }
        >
          <option value="implements">{t("Implements", "ތަންފީޛުކުރޭ")}</option>
          <option value="refers_to">{t("Refers to", "ހަވާލާދޭ")}</option>
        </select>
      </label>
      <label>
        {t("Rationale", "ސަބަބު")}{" "}
        <textarea
          required
          maxLength={2000}
          value={rationale}
          onChange={(event) => setRationale(event.target.value)}
          dir="auto"
        />
      </label>
      <button
        disabled={
          busy || !legalTarget || !excerpt.trim() || excerpt.length > 4000
        }
      >
        {t("Save connection", "ގުޅުން ސޭވްކުރޭ")}
      </button>
      {error !== undefined && (
        <p role="alert">
          {error === "409"
            ? t("This connection already exists.", "މި ގުޅުން އެބައޮތް.")
            : t("Connection could not be saved.", "ގުޅުން ސޭވް ނުކުރެވުނު.")}
        </p>
      )}
    </form>
  );
}

export function ConnectionsPanel({
  workspaceId,
  documentId,
  legal,
  canCreate = true,
  t,
}: {
  workspaceId: string;
  documentId: string;
  legal?: Legal;
  canCreate?: boolean;
  t: Label;
}) {
  const location = useLocation();
  const [reload, refresh] = useState(0);
  const [after, paginate] = useState("");
  const [adding, add] = useState(false);
  const [editing, edit] = useState<string>();
  const [rationale, setRationale] = useState("");
  const [failure, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/api/v1/workspaces/${workspaceId}`;
  const path = `${base}/connections`;
  const highlighted = legal
    ? ""
    : new URLSearchParams(location.search).get("connection");
  const query = new URLSearchParams({ documentId });
  if (legal) query.set("provisionId", legal.provisionId);
  if (highlighted) query.set("connectionId", highlighted);
  else if (after) query.set("after", after);
  const result = useLegalQuery<Page<SourceConnection> & { canEdit: boolean }>(
    `${path}?${query}`,
    reload,
  );
  if (!result?.value) return null;
  const { items, next, canEdit } = result.value;
  async function change(item: SourceConnection, action: "revise" | "retract") {
    setBusy(true);
    fail(false);
    try {
      await post(`${path}/${item.id}/revisions`, {
        revision: item.revision,
        action,
        ...(action === "revise" ? { rationale } : {}),
      });
      edit(undefined);
      refresh((n) => n + 1);
    } catch {
      fail(true);
      refresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="connections-panel">
      <h3>{t("Connections", "ގުޅުންތައް")}</h3>
      {highlighted && (
        <Link to={`/library/${documentId}`}>
          {t("All connections", "ހުރިހާ ގުޅުންތައް")}
        </Link>
      )}
      {canEdit && canCreate && !highlighted && (
        <button type="button" onClick={() => add(!adding)}>
          {adding ? t("Cancel", "ކެންސަލް") : t("Add connection", "ގުޅުމެއް އިތުރުކުރޭ")}
        </button>
      )}
      {adding && (
        <ConnectionForm
          base={base}
          legal={legal}
          policyId={legal ? undefined : documentId}
          t={t}
          betterTitle={(item) => t(item.titleEn, item.titleDv)}
          saved={() => {
            add(false);
            paginate("");
            refresh((n) => n + 1);
          }}
        />
      )}
      {items.length === 0 && (
        <p>{t("No accessible connections.", "ފެންނަ ގުޅުމެއް ނެތް.")}</p>
      )}
      {failure && (
        <p role="alert">
          {t(
            "Connection changed or is unavailable. Try again.",
            "ގުޅުން ބަދަލުވެއްޖެ ނުވަތަ ނެތް.",
          )}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <p>
              {legal
                ? item.relation === "implements"
                  ? t("Implemented by", "ތަންފީޛުކުރާ")
                  : t("Referred to by", "ހަވާލާދޭ")
                : item.relation === "implements"
                  ? t("Implements", "ތަންފީޛުކުރޭ")
                  : t("Refers to", "ހަވާލާދޭ")}{" "}
              {legal ? (
                <Link
                  to={`/library/${item.policy.documentId}?connection=${item.id}`}
                >
                  <bdi>{item.policyTitle}</bdi>
                </Link>
              ) : (
                <Link
                  to={`/clause-explorer/${item.legal.documentId}/versions/${item.legal.sequence}/${item.legal.provisionId}/${item.legal.revision}`}
                >
                  <bdi>
                    {item.legalTitle} · {item.legalNumber}
                  </bdi>
                </Link>
              )}
            </p>
            <p>
              {t("Extracted passage", "ނެރެފައިވާ ބައި")} · {t("Version", "އިސްދާރު")}{" "}
              {item.policy.sequence} ·{" "}
              {item.policy.anchorKind === "page"
                ? t("Page", "ޞަފްޙާ")
                : t("Line", "ފޮޅުވަތް")}{" "}
              {item.policy.anchorNumber}
            </p>
            <blockquote dir="auto">{item.passage}</blockquote>
            {(item.policyStale || item.legalStale) && (
              <p>{t("A newer source version exists.", "އާ އިސްދާރެއް އެބައޮތް.")}</p>
            )}
            <p dir="auto">{item.rationale}</p>
            {canEdit &&
              (editing === item.id ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void change(item, "revise");
                  }}
                >
                  <label>
                    {t("Rationale", "ސަބަބު")}{" "}
                    <textarea
                      maxLength={2000}
                      required
                      value={rationale}
                      onChange={(event) => setRationale(event.target.value)}
                    />
                  </label>
                  <button disabled={busy}>
                    {t("Save rationale", "ސަބަބު ސޭވްކުރޭ")}
                  </button>
                  <button type="button" onClick={() => edit(undefined)}>
                    {t("Cancel", "ކެންސަލް")}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setRationale(item.rationale);
                    edit(item.id);
                  }}
                >
                  {t("Edit rationale", "ސަބަބު ބަދަލުކުރޭ")}
                </button>
              ))}
            {canEdit && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void change(item, "retract")}
              >
                {t("Retract connection", "ގުޅުން އުނިކުރޭ")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {after && (
        <button type="button" onClick={() => paginate("")}>
          {t("First page", "ފުރަތަމަ ޞަފްޙާ")}
        </button>
      )}
      {next && (
        <button type="button" onClick={() => paginate(next)}>
          {t("Next page", "ދެން އޮތް ޞަފްޙާ")}
        </button>
      )}
    </section>
  );
}
