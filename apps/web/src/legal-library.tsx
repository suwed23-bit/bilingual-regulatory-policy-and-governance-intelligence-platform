import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import type { z } from "zod";
import type { legalSourceInput } from "../../../packages/contracts/src/index.js";
import type { Preferences } from "../../../packages/contracts/src/index.js";

export type Locale = Preferences["locale"];
export type Label = (en: string, dv: string) => string;
export type LegalProps = { workspace: { id: string }; locale: Locale };
export type Source = z.infer<typeof legalSourceInput>;
type SourceRow = {
  id: string;
  metadata: Source;
  rights: string;
  revision: number;
  document_id: string | null;
};
type Instrument = {
  document_id: string;
  metadata: Source;
  status: string;
  sequence: number | null;
  original_export: boolean;
};

export function legalText(locale: Locale): Label {
  return (en, dv) => (locale === "dv" ? dv : en);
}

export async function legalRequest<T>(
  path: string,
  signal?: AbortSignal,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(path, { ...init, signal });
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

export function legalPost(value: object): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  };
}

export function useLegalQuery<T>(path: string, revision = 0) {
  const [state, setState] = useState<{
    path: string;
    value?: T;
    error?: boolean;
  }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void legalRequest<T>(path, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ path, value });
      },
      () => {
        if (!controller.signal.aborted) setState({ path, error: true });
      },
    );
    return () => controller.abort();
  }, [path, revision]);
  return path && state?.path === path ? state : undefined;
}

export function LegalState({
  loading,
  children,
  t,
}: {
  loading: boolean;
  children?: ReactNode;
  t: Label;
}) {
  return loading ? (
    <p role="status">{t("Loading…", "ލޯޑު ކުރަނީ…")}</p>
  ) : (
    (children ?? (
      <p role="alert">
        {t(
          "Legal staging is unavailable or access has changed.",
          "ޤާނޫނީ ސޯސްތައް މިހާރު ނުލިބޭ.",
        )}
      </p>
    ))
  );
}

export function SourceDetails({ source, t }: { source: Source; t: Label }) {
  const unknown = t("Unknown", "ނޭނގޭ");
  const labels: Record<string, string> = {
    unknown,
    "in-force": t("In force", "ތަންފީޛުވެފައި"),
    amended: t("Amended", "އިސްލާހުކޮށްފައި"),
    repealed: t("Repealed", "އުވާލާފައި"),
    original: t("Original", "އަސްލު"),
    "official-translation": t("Official translation", "ރަސްމީ ތަރުޖަމާ"),
    "functional-translation": t("Functional translation", "ފަހުމުކުރުމުގެ ތަރުޖަމާ"),
  };
  return (
    <dl className="legal-metadata">
      {[
        [t("Instrument number", "ޤާނޫނު ނަންބަރު"), source.number],
        [t("Jurisdiction", "ޤާނޫނީ ދާއިރާ"), source.jurisdiction],
        [t("Issuer", "ނެރުނު ފަރާތް"), source.issuer],
        [t("Edition", "އިސްދާރު"), source.edition],
        [t("Published", "ޝާއިޢުކުރި ތާރީޚް"), source.published ?? unknown],
        [t("Effective from", "ތަންފީޛުވާ ތާރީޚް"), source.effective ?? unknown],
        [t("Legal status", "ޤާނޫނީ ޙާލަތް"), labels[source.status]],
        [t("Language", "ބަސް"), source.language === "dv" ? "ދިވެހި" : "English"],
        [t("Text authority", "ލިޔުމުގެ ޙައިސިއްޔަތު"), labels[source.authority]],
        [
          t("Source verification", "މަސްދަރުގެ ކަށަވަރުކަން"),
          source.synthetic
            ? t("Synthetic fixture", "މިސާލު ލިޔުން")
            : source.verified
              ? t("Recorded as verified", "ކަށަވަރުކޮށްފައި")
              : t("Unverified", "ކަށަވަރުނުކުރާ"),
        ],
      ].map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
      {source.url && (
        <div>
          <dt>{t("Publisher source", "މަސްދަރު")}</dt>
          <dd>
            <a href={source.url} target="_blank" rel="noreferrer">
              <bdi>{source.url}</bdi>
            </a>
          </dd>
        </div>
      )}
    </dl>
  );
}

export function LegalLibrary({ workspace, locale }: LegalProps) {
  const t = legalText(locale);
  const { documentId } = useParams();
  const base = `/api/v1/workspaces/${workspace.id}/legal`;
  const [cursor, setCursor] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [refresh, bump] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const sources = useLegalQuery<{ items: SourceRow[]; next: string | null }>(
    `${base}/sources?${new URLSearchParams(cursor ? { after: cursor } : {})}`,
    refresh,
  );
  const instruments = useLegalQuery<{
    items: Instrument[];
    next: string | null;
  }>(
    `${base}/instruments?${new URLSearchParams(filter ? { q: filter } : {})}`,
    refresh,
  );
  const detail = useLegalQuery<Instrument>(
    documentId ? `${base}/instruments/${documentId}` : "",
    refresh,
  );
  async function run(task: () => Promise<unknown>) {
    setPending(true);
    setFailed(false);
    setMessage("");
    try {
      await task();
      bump((value) => value + 1);
      setMessage(t("Saved.", "ސޭވްކުރި."));
    } catch {
      setFailed(true);
      setMessage(
        t(
          "Could not save. Check the permissions and refresh the list.",
          "ސޭވް ނުކުރެވުނު. ހުއްދަ ބައްލަވާ.",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="legal-page">
      <h1>{t("Legal Library", "ޤާނޫނީ ލައިބްރަރީ")}</h1>
      <p>
        {t("Restricted staging for permitted sources.", "ހުއްދަލިބިފައިވާ ޤާނޫނީ މަސްދަރުތައް.")}
      </p>
      {message && <p role={failed ? "alert" : "status"}>{message}</p>}
      {documentId ? (
        <>
          <Link to="/legal-library">
            {t("Back to Legal Library", "ޤާނޫނީ ލައިބްރަރީ")}
          </Link>
          <LegalState t={t} loading={!detail}>
            {detail?.value && (
              <InstrumentDetails
                data={detail.value}
                base={base}
                t={t}
                refresh={() => bump((value) => value + 1)}
              />
            )}
          </LegalState>
        </>
      ) : (
        <LegalState t={t} loading={!sources || !instruments}>
          {sources?.value && instruments?.value && (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setFilter(search.trim());
                }}
              >
                <label>
                  {t("Search titles and instrument numbers", "ސުރުޚީ އަދި ނަންބަރު ހޯދާ")}
                  <input
                    type="search"
                    maxLength={120}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <button type="submit" className="workspace-action">
                  {t("Search", "ހޯދާ")}
                </button>
              </form>
              <ul>
                {instruments.value.items.map((item) => (
                  <li key={item.document_id}>
                    <Link to={`/legal-library/${item.document_id}`}>
                      <bdi>{item.metadata.title}</bdi> ·{" "}
                      <bdi>{item.metadata.number}</bdi>
                    </Link>
                    {item.metadata.synthetic && <> · {t("Synthetic", "މިސާލު")}</>}
                  </li>
                ))}
              </ul>
              {!instruments.value.items.length && (
                <p>{t("No matching instruments.", "ގުޅޭ ޤާނޫނެއް ނެތް.")}</p>
              )}
              <details>
                <summary>{t("Register a source", "މަސްދަރު ރަޖިސްޓަރުކުރޭ")}</summary>
                <SourceForm
                  t={t}
                  pending={pending}
                  save={(data) =>
                    run(() =>
                      legalRequest(
                        `${base}/sources`,
                        undefined,
                        legalPost(data),
                      ),
                    )
                  }
                />
              </details>
              <h2>{t("Source register", "މަސްދަރުތަކުގެ ރަޖިސްޓަރު")}</h2>
              {sources.value.items.map((row) => (
                <details key={row.id}>
                  <summary>
                    <bdi>{row.metadata.title}</bdi> ·{" "}
                    {
                      {
                        pending: t("Rights pending", "ހައްޤު އިންތިޒާރުގައި"),
                        permitted: t("Reuse permitted", "ހުއްދަލިބިފައި"),
                        denied: t("Reuse denied", "ހުއްދަނުދިން"),
                        revoked: t("Reuse revoked", "ހުއްދަ އުނިކުރި"),
                      }[row.rights]
                    }
                  </summary>
                  <SourceDetails source={row.metadata} t={t} />
                  {row.rights !== "revoked" && (
                    <RightsForm
                      key={row.revision}
                      row={row}
                      t={t}
                      pending={pending}
                      save={(data) =>
                        run(() =>
                          legalRequest(
                            `${base}/sources/${row.id}/rights`,
                            undefined,
                            legalPost(data),
                          ),
                        )
                      }
                    />
                  )}
                  {row.rights === "permitted" && !row.document_id && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        const body = new FormData(event.currentTarget);
                        void run(async () => {
                          const result = await legalRequest<{
                            documentId: string;
                          }>(`${base}/sources/${row.id}/import`, undefined, {
                            method: "POST",
                            headers: { "Idempotency-Key": crypto.randomUUID() },
                            body,
                          });
                          if (!result.documentId)
                            throw new Error("Missing document");
                        });
                      }}
                    >
                      <label>
                        {t("Original PDF or TXT", "އަސްލު PDF ނުވަތަ TXT")}
                        <input
                          type="file"
                          name="file"
                          accept=".pdf,.txt"
                          required
                        />
                      </label>
                      <button
                        type="submit"
                        className="workspace-action"
                        disabled={pending}
                      >
                        {t("Import original", "އަސްލު އިމްޕޯޓްކުރޭ")}
                      </button>
                    </form>
                  )}
                </details>
              ))}
              <div className="action-row">
                {cursor && (
                  <button
                    className="workspace-action"
                    onClick={() => setCursor("")}
                  >
                    {t("First sources", "ފުރަތަމަ މަސްދަރުތައް")}
                  </button>
                )}
                {sources.value.next && (
                  <button
                    className="workspace-action"
                    onClick={() => setCursor(sources.value!.next!)}
                  >
                    {t("Next sources", "ދެން މަސްދަރުތައް")}
                  </button>
                )}
              </div>
            </>
          )}
        </LegalState>
      )}
    </section>
  );
}

function InstrumentDetails({
  data,
  base,
  t,
  refresh,
}: {
  data: Instrument;
  base: string;
  t: Label;
  refresh: () => void;
}) {
  const versionPath = `${data.document_id}/versions/${data.sequence}`;
  return (
    <>
      <h2>
        <bdi>{data.metadata.title}</bdi>
      </h2>
      <SourceDetails source={data.metadata} t={t} />
      <p role="status">
        {
          {
            queued: t("Extraction queued", "އެކްސްޓްރެކްޝަން ފާލީގައި"),
            processing: t("Extracting native text", "އަސްލު ލިޔުން ނަގަނީ"),
            failed: t("Extraction failed", "ލިޔުން ނުނެގުނު"),
            needs_ocr: t("This file requires OCR.", "މި ފައިލަށް OCR ބޭނުންވޭ."),
            ready: t("Native text available for review", "ބަލައިލުމަށް އަސްލު ލިޔުން ލިބޭ"),
          }[data.status]
        }
      </p>
      <div className="action-row">
        {data.status === "ready" && (
          <Link to={`/clause-explorer/${versionPath}`}>
            {t("Review provisions", "މާއްދާތައް ބަލާ")}
          </Link>
        )}
        {data.sequence && data.original_export && (
          <a href={`${base}/instruments/${versionPath}/original`}>
            {t("Download original", "އަސްލު ޑައުންލޯޑުކުރޭ")}
          </a>
        )}
        <button className="workspace-action" onClick={refresh}>
          {t("Refresh", "ރިފްރެޝްކުރޭ")}
        </button>
      </div>
    </>
  );
}

const valueOf = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
function SourceForm({
  t,
  pending,
  save,
}: {
  t: Label;
  pending: boolean;
  save: (source: Source) => Promise<void>;
}) {
  const labels = {
    title: t("Title", "ސުރުޚީ"),
    number: t("Instrument number", "ޤާނޫނު ނަންބަރު"),
    jurisdiction: t("Jurisdiction", "ޤާނޫނީ ދާއިރާ"),
    issuer: t("Issuer", "ނެރުނު ފަރާތް"),
    edition: t("Edition", "އިސްދާރު"),
  };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save({
      title: valueOf(data, "title"),
      number: valueOf(data, "number"),
      jurisdiction: valueOf(data, "jurisdiction"),
      issuer: valueOf(data, "issuer"),
      edition: valueOf(data, "edition"),
      url: valueOf(data, "url") || null,
      language: valueOf(data, "language") as Source["language"],
      published: valueOf(data, "published") || null,
      effective: valueOf(data, "effective") || null,
      status: valueOf(data, "status") as Source["status"],
      authority: valueOf(data, "authority") as Source["authority"],
      verified: data.has("verified"),
      synthetic: data.has("synthetic"),
    });
  }
  return (
    <form onSubmit={submit} className="legal-form">
      {Object.entries(labels).map(([name, label]) => (
        <label key={name}>
          {label}
          <input name={name} required maxLength={240} dir="auto" />
        </label>
      ))}
      <label>
        {t("Publisher URL", "މަސްދަރު URL")}
        <input name="url" type="url" dir="ltr" maxLength={1000} />
      </label>
      <label>
        {t("Language", "ބަސް")}
        <select name="language">
          <option value="dv">ދިވެހި</option>
          <option value="en">English</option>
        </select>
      </label>
      <label>
        {t("Publication date", "ޝާއިޢުކުރި ތާރީޚް")}
        <input name="published" type="date" />
      </label>
      <label>
        {t("Effective date", "ތަންފީޛުވާ ތާރީޚް")}
        <input name="effective" type="date" />
      </label>
      <label>
        {t("Legal status", "ޤާނޫނީ ޙާލަތް")}
        <select name="status">
          <option value="unknown">{t("Unknown", "ނޭނގޭ")}</option>
          <option value="in-force">{t("In force", "ތަންފީޛުވެފައި")}</option>
          <option value="amended">{t("Amended", "އިސްލާހުކޮށްފައި")}</option>
          <option value="repealed">{t("Repealed", "އުވާލާފައި")}</option>
        </select>
      </label>
      <label>
        {t("Text authority", "ލިޔުމުގެ ޙައިސިއްޔަތު")}
        <select name="authority">
          <option value="unknown">{t("Unknown", "ނޭނގޭ")}</option>
          <option value="original">{t("Original", "އަސްލު")}</option>
          <option value="official-translation">
            {t("Official translation", "ރަސްމީ ތަރުޖަމާ")}
          </option>
          <option value="functional-translation">
            {t("Functional translation", "ފަހުމުކުރުމުގެ ތަރުޖަމާ")}
          </option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" name="verified" />
        {t("I verified the source and edition", "މަސްދަރާއި އިސްދާރު ކަށަވަރުކޮށްފީ")}
      </label>
      <label className="check">
        <input type="checkbox" name="synthetic" />
        {t("Synthetic fixture", "މިސާލު ލިޔުން")}
      </label>
      <button className="workspace-action" disabled={pending}>
        {t("Save source", "މަސްދަރު ސޭވްކުރޭ")}
      </button>
    </form>
  );
}

function RightsForm({
  row,
  t,
  pending,
  save,
}: {
  row: SourceRow;
  t: Label;
  pending: boolean;
  save: (value: object) => Promise<void>;
}) {
  return (
    <form
      className="legal-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void save({
          revision: row.revision,
          decision: valueOf(data, "decision"),
          evidence: valueOf(data, "evidence"),
          acquisition: data.has("acquisition"),
          storage: data.has("storage"),
          indexing: data.has("indexing"),
          display: data.has("display"),
          export: data.has("export"),
        });
      }}
    >
      <label>
        {t("Reuse decision", "ހައްޤުގެ ނިންމުން")}
        <select name="decision">
          {row.rights === "permitted" ? (
            <option value="revoked">{t("Revoke", "އުނިކުރޭ")}</option>
          ) : (
            <>
              <option value="permitted">
                {t("Permit restricted reuse", "ހުއްދަ ދޭ")}
              </option>
              <option value="denied">{t("Deny", "ހުއްދަ ނުދޭ")}</option>
            </>
          )}
        </select>
      </label>
      <label>
        {t("Rights evidence", "ހައްޤުގެ ހެކި")}
        <textarea name="evidence" required maxLength={1000} dir="auto" />
      </label>
      {row.rights !== "permitted" &&
        Object.entries({
          acquisition: t("Acquisition", "ލިބިގަތުން"),
          storage: t("Storage", "ގުދަންކުރުން"),
          indexing: t("Indexing", "ފިހުރިސްތުކުރުން"),
          display: t("Restricted display", "ހުއްދައާއެކު ދެއްކުން"),
          export: t("Report export", "ރިޕޯޓު އެކްސްޕޯޓް"),
        }).map(([name, label]) => (
          <label key={name} className="check">
            <input type="checkbox" name={name} />
            {label}
          </label>
        ))}
      <button className="workspace-action" disabled={pending}>
        {t("Record reuse decision", "ނިންމުން ސޭވްކުރޭ")}
      </button>
    </form>
  );
}
