import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { z } from "zod";
import {
  corpusEntriesSchema,
  corpusOverviewSchema,
  corpusSnapshotListSchema,
} from "../../../packages/contracts/src/index.js";
import type {
  corpusContentSchema,
  corpusEntryViewSchema,
  corpusOriginSchema,
  corpusStatusSchema,
  Preferences,
  Workspace,
} from "../../../packages/contracts/src/index.js";

type Overview = z.infer<typeof corpusOverviewSchema>;
type Entry = z.infer<typeof corpusEntryViewSchema>;
type Content = z.infer<typeof corpusContentSchema>;
type Origin = z.infer<typeof corpusOriginSchema>;
type Status = z.infer<typeof corpusStatusSchema>;
type Labels = (en: string, dv: string) => string;
type Send = (
  path: string,
  data: unknown,
  method?: "POST" | "PATCH",
) => Promise<unknown>;
const get = (form: FormData, name: string) => String(form.get(name) ?? "");
const list = (form: FormData, name: string) =>
  get(form, name)
    .split("\n")
    .map((value) => value.trim())
    .filter(Boolean);
const tabs = [
  "sources",
  "pairs",
  "review",
  "terms",
  "import",
  "snapshots",
] as const;
type Tab = (typeof tabs)[number];

function readContent(form: FormData): Content {
  return {
    en: get(form, "en"),
    dv: get(form, "dv"),
    anchor: get(form, "anchor"),
    domain: get(form, "domain") === "legal" ? "legal" : "general",
    meaning: get(form, "meaning"),
    variants: get(form, "variants"),
    entitiesEn: list(form, "entitiesEn"),
    entitiesDv: list(form, "entitiesDv"),
    consent: get(form, "consent"),
    alignment: Number(get(form, "alignment")),
  };
}

const statusLabel = (status: string, t: Labels) =>
  ({
    "owner-checked": t("Owner-checked", "މިލްކުވެރިޔާ ބަލާފައި"),
    draft: t("Draft", "ޑްރާފްޓް"),
    submitted: t("Submitted", "ހުށަހަޅާފައި"),
    reviewed: t("Reviewed", "ބަލާފައި"),
    rejected: t("Rejected", "ޤަބޫލު ނުކުރެވުނު"),
    pending: t("Pending", "އިންތިޒާރުގައި"),
    approved: t("Approved", "ހުއްދަދީފައި"),
    denied: t("Denied", "ހުއްދަ ނުދިން"),
    revoked: t("Revoked", "ހުއްދަ އުނިކުރި"),
  })[status] ?? status;

function problem(code: string, t: Labels) {
  switch (code) {
    case "CORPUS_EXPERIMENT_REQUIREMENTS":
      return t(
        "Prepare owner-checked human pairs from separate training and validation families with documented training rights.",
        "ތަޖުރިބާއަށް ހުއްދަލިބިފައިވާ ދެބަސް ޖޯޑު ބޭނުންވޭ.",
      );
    case "CORPUS_FREEZE_REQUIREMENTS":
      return t(
        "A freeze requires reviewed, rights-cleared training and validation families, at least 20 legal reference pairs, and a separate general reference set.",
        "ފްރީޒްކުރުމަށް ހުއްދަލިބިފައިވާ ޖޯޑުތަކާއި ބަލާފައިވާ މިސާލުތައް ބޭނުންވޭ.",
      );
    case "CORPUS_REVIEW_VALIDATION":
      return t(
        "Check both scripts, numbers, named entities, alignment and personal information.",
        "ދެބަހުގެ އަކުރާއި ނަންބަރާއި ނަމާއި ތަފްސީލު ބައްލަވާ.",
      );
    case "CORPUS_MACHINE_DRAFT":
      return t(
        "A machine draft cannot receive human-origin approval.",
        "މެޝިނުން ހެދި ޑްރާފްޓަށް މީހެއްގެ އަސްލު ހުއްދަ ނުލިބޭ.",
      );
    case "CORPUS_CONFLICT":
      return t(
        "This action conflicts with the current revision, state or independent-review rule.",
        "މި ޢަމަލު މިހާރުގެ ޙާލަތާ އެއްގޮތެއްނޫން.",
      );
    case "CORPUS_IMPORT_FORMAT":
      return t(
        "Use the four specified fields and at most 50 valid rows.",
        "ބަޔާންކުރި ހަތަރު ބައިގައި 50 ރޯއަށް ވުރެ ގިނަ ނުލާ.",
      );
    case "CORPUS_ROLE_REQUIRED":
      return t(
        "Your corpus role does not allow this action.",
        "ކޯޕަސް ރޯލުން މި ޢަމަލަށް ހުއްދަ ނުލިބޭ.",
      );
    default:
      return t(
        "Corpus Studio could not complete the request.",
        "ކޯޕަސް ރިކުއެސްޓް ފުރިހަމަނުވި.",
      );
  }
}

export function CorpusStudio({
  workspace,
  locale,
}: {
  workspace: Workspace;
  locale: Preferences["locale"];
}) {
  const t: Labels = (en, dv) => (locale === "dv" ? dv : en);
  const base = `/api/v1/workspaces/${workspace.id}/corpus`;
  const [tab, setTab] = useState<Tab>("sources");
  const [overview, setOverview] = useState<Overview>();
  const [loading, setLoading] = useState(true);
  const [serial, refresh] = useState(0);
  const [pending, busy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [after, setAfter] = useState<string>();
  const [editing, setEditing] = useState<Entry>();
  const [rights, setRights] = useState<Overview["sources"][number]>();
  const [snapshots, setSnapshots] = useState<
    z.infer<typeof corpusSnapshotListSchema>
  >([]);
  const [filter, setFilter] = useState<Status | "">("");
  useEffect(() => {
    const abort = new AbortController();
    fetch(base, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) {
          if (response.status === 401 || response.status === 404)
            return undefined;
          throw new Error();
        }
        return corpusOverviewSchema.parse(await response.json());
      })
      .then((value) => {
        if (abort.signal.aborted) return;
        setOverview(value);
        setLoading(false);
        if (!value) {
          setEntries([]);
          setSnapshots([]);
          setEditing(undefined);
          setRights(undefined);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setError("CORPUS_ERROR");
          setLoading(false);
        }
      });
    return () => abort.abort();
  }, [base, serial]);
  useEffect(() => {
    if (!overview || tab === "sources" || tab === "import") return;
    const abort = new AbortController();
    const query = new URLSearchParams({
      kind: tab === "terms" ? "term" : "pair",
    });
    if (filter) query.set("status", filter);
    if (after) query.set("after", after);
    fetch(
      tab === "snapshots" ? `${base}/snapshots` : `${base}/entries?${query}`,
      { signal: abort.signal },
    )
      .then(async (response) => {
        if (!response.ok) {
          if (
            (response.status === 401 || response.status === 404) &&
            !abort.signal.aborted
          ) {
            setOverview(undefined);
            setEntries([]);
            setSnapshots([]);
            setEditing(undefined);
            setRights(undefined);
          }
          throw new Error();
        }
        const value = await response.json();
        if (abort.signal.aborted) return;
        if (tab === "snapshots")
          setSnapshots(corpusSnapshotListSchema.parse(value));
        else {
          setEntries(corpusEntriesSchema.parse(value.entries));
          setNext(typeof value.next === "string" ? value.next : null);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("CORPUS_ERROR");
      });
    return () => abort.abort();
  }, [base, overview, tab, filter, after, serial]);
  useEffect(() => {
    const recheck = () => refresh((value) => value + 1);
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, []);
  function choose(value: Tab) {
    setTab(value);
    setEntries([]);
    setNext(null);
    setAfter(undefined);
    setEditing(undefined);
    setRights(undefined);
    setFilter(value === "review" ? "submitted" : "");
    setNotice("");
    setError("");
  }
  async function send(
    path: string,
    data: unknown,
    method: "POST" | "PATCH" = "POST",
  ) {
    setError("");
    setNotice("");
    busy(true);
    try {
      const response = await fetch(`${base}/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(
          typeof result.code === "string" ? result.code : "CORPUS_ERROR",
        );
        if (response.status === 401) {
          setOverview(undefined);
          setEntries([]);
          setSnapshots([]);
          setEditing(undefined);
          setRights(undefined);
        }
        return undefined;
      }
      if (!(
        path === "imports" &&
        typeof data === "object" &&
        data &&
        "commit" in data &&
        !data.commit
      )) {
        if (path.startsWith("entries") || path === "imports") {
          setEntries([]);
          setNext(null);
        }
        setNotice(t("Saved", "ސޭވްކުރެވިއްޖެ"));
        refresh((value) => value + 1);
      }
      return result;
    } catch {
      setError("CORPUS_ERROR");
      return undefined;
    } finally {
      busy(false);
    }
  }
  const title = t("Corpus Studio", "ކޯޕަސް ސްޓޫޑިއޯ");
  if (loading || !overview)
    return (
      <>
        <h1>{title}</h1>
        {error ? (
          <p role="alert">{problem(error, t)}</p>
        ) : (
          <p role="status">
            {loading
              ? t("Loading corpus", "ކޯޕަސް ލޯޑު ކުރަނީ")
              : t(
                  "Corpus access is unavailable in this workspace.",
                  "މި ވާކްސްޕޭސްގައި ކޯޕަސް ނުލިބޭ.",
                )}
          </p>
        )}
      </>
    );
  const personal = overview.mode === "personal";
  const statuses = personal
    ? (["draft", "owner-checked"] as const)
    : (["draft", "submitted", "reviewed", "rejected"] as const);
  const edit = overview.roles.some(
    (role) => role === "admin" || role === "contributor",
  );
  const canReview = overview.roles.includes("reviewer");
  const canRights = overview.roles.includes("rights");
  const evaluator = overview.roles.includes("evaluator");
  const mayEdit = Boolean(
    editing &&
    editing.creator_id === overview.user &&
    (edit || (evaluator && editing.reference)),
  );
  const mayReview = Boolean(
    editing && editing.creator_id !== overview.user && canReview,
  );
  const tabNames = {
    sources: t("Sources", "މަސްދަރު"),
    pairs: t("Bilingual pairs", "ދެބަސް ޖޯޑުތައް"),
    review: t("Review queue", "ބަލާ ގޮތް"),
    terms: t("Dictionary", "ރަދީފު"),
    import: t("Import", "އިމްޕޯޓް"),
    snapshots: personal
      ? t("Experiment datasets", "ތަޖުރިބާގެ ޑޭޓާ")
      : t("Snapshots", "ސްނެޕްޝޮޓް"),
  };
  return (
    <div className="corpus-studio">
      <h1>{title}</h1>
      {personal && <h2>{t("Personal Development Mode", "އަމިއްލަ ތަރައްޤީ މޯޑު")}</h2>}
      <p className="muted">
        {personal
          ? t(
              "Check your own drafts and prepare rights-cleared datasets for personal experiments.",
              "އަމިއްލަ ޑްރާފްޓުތައް ބަލާ ތަޖުރިބާއަށް ޑޭޓާ ތައްޔާރުކުރޭ.",
            )
          : t(
              "Contribute original or authorized bilingual material for independent review.",
              "ހުއްދަލިބިފައިވާ ދެބަހުގެ ލިޔުން ބަލައިލުމަށް ހުށަހަޅާ.",
            )}
      </p>
      <div className="corpus-counts">
        <span>
          {tabNames.sources} <bdi>{overview.sources.length}</bdi>
        </span>
        <span>
          {statusLabel("pending", t)}{" "}
          <bdi>
            {
              overview.sources.filter(
                (source) => source.rights_status === "pending",
              ).length
            }
          </bdi>
        </span>
        {statuses.map((status) => (
          <span key={status}>
            {statusLabel(status, t)} <bdi>{overview.counts[status] ?? 0}</bdi>
          </span>
        ))}
      </div>
      <nav className="corpus-actions" aria-label={title}>
        {tabs
          .filter((value) => value !== "snapshots" || evaluator || personal)
          .filter((value) => value !== "review" || !personal)
          .filter((value) => value !== "import" || edit || evaluator)
          .map((value) => (
            <button
              key={value}
              type="button"
              className="workspace-action"
              aria-pressed={tab === value}
              onClick={() => choose(value)}
            >
              {tabNames[value]}
            </button>
          ))}
      </nav>
      {error && <p role="alert">{problem(error, t)}</p>}
      {notice && <p role="status">{notice}</p>}
      <h2>{tabNames[tab]}</h2>
      {tab === "sources" && (
        <>
          <ul className="corpus-list">
            {overview.sources.map((source) => (
              <li key={source.id}>
                <strong>
                  <bdi>{source.metadata.title}</bdi>
                </strong>
                <span>
                  <bdi>{source.metadata.publisher}</bdi> ·{" "}
                  <bdi>{source.metadata.version}</bdi> ·{" "}
                  {statusLabel(source.rights_status, t)}
                </span>
                <RecordHistory
                  t={t}
                  url={`${base}/sources/${source.id}/history`}
                  kind="rights"
                  version={source.rights_revision}
                />
                {canRights &&
                  (personal || source.creator_id !== overview.user) &&
                  source.rights_status !== "revoked" && (
                    <button
                      className="workspace-action"
                      type="button"
                      onClick={() => setRights(source)}
                    >
                      {t("Record rights decision", "ހައްޤުގެ ނިންމުން")}
                    </button>
                  )}
              </li>
            ))}
          </ul>
          {!overview.sources.length && (
            <p>{t("No sources registered.", "މަސްދަރެއް ރަޖިސްޓަރުކޮށްފައެއްނެތް.")}</p>
          )}
          {rights && (
            <RightsForm
              key={rights.id}
              source={rights}
              t={t}
              pending={pending}
              onSave={async (data) => {
                if (await send(`sources/${rights.id}/rights`, data))
                  setRights(undefined);
              }}
            />
          )}
          {edit && <SourceForm t={t} pending={pending} send={send} />}
        </>
      )}
      {(tab === "pairs" || tab === "terms" || tab === "review") && (
        <>
          <label>
            {t("Filter by status", "ޙާލަތުން ފިލްޓަރު")}
            <select
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value as Status | "");
                setEntries([]);
                setAfter(undefined);
              }}
            >
              <option value="">{t("All statuses", "ހުރިހާ ޙާލަތް")}</option>
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status, t)}
                </option>
              ))}
            </select>
          </label>
          <ul className="corpus-list">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="workspace-action corpus-entry-button"
                  onClick={() => setEditing(entry)}
                >
                  <bdi>{entry.content.anchor}</bdi>
                  <span>{statusLabel(entry.status, t)}</span>
                </button>
                <p>
                  <bdi>{entry.content.en}</bdi> ·{" "}
                  <bdi lang="dv">{entry.content.dv}</bdi>
                </p>
                {entry.reviewer_id && (
                  <small>
                    {t("Reviewer", "ބަލާފަރާތް")} <bdi>{entry.reviewer_id}</bdi>
                  </small>
                )}
              </li>
            ))}
          </ul>
          {!entries.length && (
            <p>{t("No entries on this page.", "މި ޞަފްޙާގައި ރެކޯޑެއް ނެތް.")}</p>
          )}
          <div className="corpus-actions">
            {after && (
              <button
                type="button"
                className="workspace-action"
                onClick={() => setAfter(undefined)}
              >
                {t("First page", "ފުރަތަމަ ޞަފްޙާ")}
              </button>
            )}
            {next && (
              <button
                type="button"
                className="workspace-action"
                onClick={() => setAfter(next)}
              >
                {t("Next page", "ދެން އޮތް ޞަފްޙާ")}
              </button>
            )}
          </div>
          {editing && (
            <div className="corpus-block">
              <h3>
                {t("Selected entry", "ހޮވާފައިވާ ރެކޯޑު")}{" "}
                <bdi>{editing.content.anchor}</bdi>
              </h3>
              <EntryEditor
                key={`${editing.id}-${editing.revision}`}
                t={t}
                sources={overview.sources}
                entry={editing}
                disabled={
                  !mayEdit ||
                  ![
                    "draft",
                    "rejected",
                    ...(personal ? ["owner-checked"] : []),
                  ].includes(editing.status) ||
                  pending
                }
                evaluator={evaluator}
                kind={editing.kind}
                onSave={async (_source, _origin, _reference, content) => {
                  if (
                    await send(
                      `entries/${editing.id}`,
                      { revision: editing.revision, content },
                      "PATCH",
                    )
                  )
                    setEditing(undefined);
                }}
              />
              <RecordHistory
                t={t}
                url={`${base}/entries/${editing.id}/history`}
                kind="entries"
                version={serial}
              />
              {((editing.status === "draft" && mayEdit) ||
                (editing.status === "submitted" && mayReview)) && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void send(`entries/${editing.id}/review`, {
                      revision: editing.revision,
                      action: get(data, "action"),
                      reason: get(data, "reason"),
                    }).then((result) => {
                      if (result) setEditing(undefined);
                    });
                  }}
                >
                  <label>
                    {personal
                      ? t("Owner check", "އަމިއްލަ ބެލުން")
                      : t("Review action", "ބަލާ އަމަލު")}
                    <select name="action">
                      {editing.status === "draft" ? (
                        <option value={personal ? "owner-check" : "submit"}>
                          {personal
                            ? t("Mark owner-checked", "މިލްކުވެރިޔާ ބަލާފައި")
                            : t("Submit for review", "ބަލާލުމަށް ހުށަހަޅާ")}
                        </option>
                      ) : (
                        <>
                          <option value="approve">
                            {t("Approve review", "ޤަބޫލުކުރޭ")}
                          </option>
                          <option value="reject">
                            {t("Reject", "ޤަބޫލު ނުކުރޭ")}
                          </option>
                        </>
                      )}
                    </select>
                  </label>
                  <label>
                    {personal
                      ? t("Check notes", "ބެލުމުގެ ނޯޓު")
                      : t("Review reason", "ސަބަބު")}
                    <input name="reason" required maxLength={600} />
                  </label>
                  <button
                    type="submit"
                    className="workspace-action"
                    disabled={pending}
                  >
                    {personal
                      ? t("Save owner check", "ބެލުން ސޭވްކުރޭ")
                      : t("Record review", "ބަލާފައި ލިޔެލާ")}
                  </button>
                </form>
              )}
            </div>
          )}
          {(edit || (evaluator && tab === "pairs")) &&
            tab !== "review" &&
            !editing &&
            overview.sources.length > 0 && (
              <>
                <h3>
                  {tab === "terms"
                    ? t("Add term", "އިސްތިލާޙެއް އިތުރުކުރޭ")
                    : t("Add draft pair", "ޑްރާފްޓް ޖޯޑެއް އިތުރުކުރޭ")}
                </h3>
                <EntryEditor
                  key={tab}
                  t={t}
                  sources={overview.sources}
                  disabled={pending}
                  evaluator={evaluator}
                  kind={tab === "terms" ? "term" : "pair"}
                  onSave={(sourceId, origin, _reference, content) =>
                    send("entries", {
                      sourceId,
                      origin,
                      reference: evaluator,
                      content,
                      kind: tab === "terms" ? "term" : "pair",
                    })
                  }
                />
              </>
            )}
        </>
      )}
      {tab === "import" && (
        <ImportForm
          t={t}
          pending={pending}
          sources={overview.sources}
          evaluator={evaluator}
          send={send}
        />
      )}
      {tab === "snapshots" && (
        <>
          {personal && (
            <p>
              {t(
                "Prepare owner-checked human pairs with recorded training rights in separate training and validation families. The dataset is for personal experiments.",
                "ތަޖުރިބާއަށް ހުއްދަލިބިފައިވާ ދެބަސް ޖޯޑުތައް ތައްޔާރުކުރޭ.",
              )}
            </p>
          )}
          <button
            type="button"
            className="workspace-action"
            disabled={pending}
            onClick={() => void send("snapshots", {})}
          >
            {personal
              ? t("Prepare dataset", "ޑޭޓާ ތައްޔާރުކުރޭ")
              : t("Freeze eligible snapshot", "ހުއްދަލިބިފައިވާ ސްނެޕްޝޮޓް ފްރީޒްކުރޭ")}
          </button>
          {!snapshots.length && (
            <p>{t("No frozen snapshots.", "ފްރީޒްކުރި ސްނެޕްޝޮޓެއް ނެތް.")}</p>
          )}
          <ul className="corpus-list">
            {snapshots.map((snapshot) => (
              <li key={snapshot.id}>
                <code dir="ltr">{snapshot.sha256}</code>
                {snapshot.invalidated_at ? (
                  <span>{t("Invalidated", "ބާތިލުކުރި")}</span>
                ) : (
                  <a href={`${base}/snapshots/${snapshot.id}`} download>
                    {personal
                      ? t("Download dataset", "ޑޭޓާ ޑައުންލޯޑް")
                      : t("Download snapshot", "ސްނެޕްޝޮޓް ޑައުންލޯޑް")}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SourcePicker({
  sources,
  t,
}: {
  sources: Overview["sources"];
  t: Labels;
}) {
  return (
    <label>
      {t("Source version", "މަސްދަރު ވަރޝަން")}
      <select name="sourceId" required defaultValue="">
        <option value="">{t("Select a source", "މަސްދަރެއް ހޮވާ")}</option>
        {sources
          .filter(
            (source) => !["denied", "revoked"].includes(source.rights_status),
          )
          .map((source) => (
            <option key={source.id} value={source.id}>
              {source.metadata.title} · {source.metadata.version}
            </option>
          ))}
      </select>
    </label>
  );
}
function SourceForm({
  t,
  pending,
  send,
}: {
  t: Labels;
  pending: boolean;
  send: Send;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const fields = [
      "title",
      "publisher",
      "provenance",
      "material",
      "document",
      "version",
      "family",
      "retrieved",
      "sourceLicense",
      "targetLicense",
      "attribution",
    ];
    const value = Object.fromEntries(
      fields.map((name) => [name, get(data, name)]),
    );
    const url = get(data, "url");
    void send("sources", { ...value, ...(url ? { url } : {}) }).then(
      (result) => {
        if (result) form.reset();
      },
    );
  }
  return (
    <form className="corpus-block" onSubmit={submit}>
      <h3>{t("Register a source", "މަސްދަރެއް ރަޖިސްޓަރުކުރޭ")}</h3>
      <div className="corpus-fields">
        {(
          [
            ["title", t("Source title", "މަސްދަރު ނަން"), 200],
            ["publisher", t("Publisher or contributor", "ޝާއިޢުކުރިފަރާތް"), 200],
            ["document", t("Document identifier", "ލިޔުން އައިޑީ"), 200],
            ["version", t("Document edition", "ލިޔުމުގެ ވަރޝަން"), 120],
            ["family", t("Document family", "ލިޔުމުގެ ގޮފި"), 200],
            ["sourceLicense", t("Source license", "މަސްދަރު ލައިސަންސް"), 200],
            ["targetLicense", t("Target license", "ތަރުޖަމާގެ ލައިސަންސް"), 200],
            ["attribution", t("Attribution", "ނަން ދިނުން"), 400],
          ] as const
        ).map(([name, label, max]) => (
          <label key={name}>
            {label}
            <input name={name} required maxLength={max} />
          </label>
        ))}
        <label>
          {t("Source type", "މަސްދަރުގެ ބާވަތް")}
          <select name="material">
            <option value="original">
              {t("Original contribution", "އަސްލު ހުށަހެޅުން")}
            </option>
            <option value="public">{t("Public source", "ޢާންމު މަސްދަރު")}</option>
          </select>
        </label>
        <label>
          {t("Source URL", "މަސްދަރު ލިންކު")}
          <input name="url" type="url" maxLength={1000} />
        </label>
        <label>
          {t("Record date", "ތާރީޚް")}
          <input name="retrieved" type="date" required />
        </label>
      </div>
      <label>
        {t("Origin and version evidence", "އަސްލު އަދި ވަރޝަން ހެކި")}
        <textarea name="provenance" required maxLength={1200} />
      </label>
      <label className="check">
        <input type="checkbox" required />
        {t(
          "I confirm this source is original or public and excludes private workspace material.",
          "މިއީ އަސްލު ނުވަތަ ޢާންމު ލިޔުމެއް. ޚާއްޞަ ލިޔުން ނުހިމެނޭ.",
        )}
      </label>
      <button type="submit" className="workspace-action" disabled={pending}>
        {t("Save source", "މަސްދަރު ސޭވްކުރޭ")}
      </button>
    </form>
  );
}

function RightsForm({
  source,
  t,
  pending,
  onSave,
}: {
  source: Overview["sources"][number];
  t: Labels;
  pending: boolean;
  onSave: (value: unknown) => Promise<void>;
}) {
  return (
    <form
      className="corpus-block"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void onSave({
          revision: source.rights_revision,
          status: get(data, "status"),
          evidence: get(data, "evidence"),
          permissions: {
            training: data.has("training"),
            evaluation: data.has("evaluation"),
            commercial: data.has("commercial"),
            redistribution: data.has("redistribution"),
          },
        });
      }}
    >
      <h3>
        {t("Rights decision", "ހައްޤުގެ ނިންމުން")} · <bdi>{source.metadata.title}</bdi>
      </h3>
      <label>
        {t("Decision", "ނިންމުން")}
        <select name="status">
          {(source.rights_status === "approved"
            ? ["revoked"]
            : ["approved", "denied"]
          ).map((value) => (
            <option key={value} value={value}>
              {statusLabel(value, t)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Rights evidence", "ހައްޤުގެ ހެކި")}
        <textarea name="evidence" required maxLength={600} />
      </label>
      {source.rights_status !== "approved" &&
        Object.entries({
          training: t("Training", "ތަމްރީނު"),
          evaluation: t("Evaluation", "ބަލާލުން"),
          commercial: t("Commercial use", "ވިޔަފާރި ބޭނުން"),
          redistribution: t("Redistribution", "އަލުން ބަހާލުން"),
        }).map(([name, label]) => (
          <label key={name} className="check">
            <input name={name} type="checkbox" />
            {label}
          </label>
        ))}
      <button type="submit" className="workspace-action" disabled={pending}>
        {t("Save rights decision", "ހައްޤުގެ ނިންމުން ސޭވްކުރޭ")}
      </button>
    </form>
  );
}

function EntryEditor({
  t,
  sources,
  entry,
  disabled,
  evaluator,
  kind,
  onSave,
}: {
  t: Labels;
  sources: Overview["sources"];
  entry?: Entry;
  disabled: boolean;
  evaluator: boolean;
  kind: "pair" | "term";
  onSave: (
    source: string,
    origin: Origin,
    reference: boolean,
    content: Content,
  ) => Promise<unknown>;
}) {
  const value = entry?.content;
  const [en, setEn] = useState(value?.en ?? "");
  const [dv, setDv] = useState(value?.dv ?? "");
  return (
    <form
      className="corpus-block"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget,
          data = new FormData(form);
        void onSave(
          get(data, "sourceId"),
          get(data, "origin") as Origin,
          data.has("reference"),
          readContent(data),
        ).then((result) => {
          if (!entry && result) {
            form.reset();
            setEn("");
            setDv("");
          }
        });
      }}
    >
      <fieldset disabled={disabled}>
        <legend>{t("Bilingual text and provenance", "ދެބަހުގެ ޓެކްސްޓާއި އަސްލު")}</legend>
        {!entry && (
          <>
            <SourcePicker sources={sources} t={t} />
            <label>
              {t("Text origin", "ޓެކްސްޓްގެ އަސްލު")}
              <select name="origin">
                <option value="human">{t("Human-origin", "މީހެއް ލިޔުނު")}</option>
                <option value="machine">
                  {t("AI-assisted draft", "އެއައި ޑްރާފްޓް")}
                </option>
                <option value="synthetic">
                  {t("Synthetic fixture", "މިސާލު ޓެސްޓް")}
                </option>
              </select>
            </label>
            {evaluator && kind === "pair" && (
              <label className="check">
                <input name="reference" type="checkbox" checked disabled />
                {t("Independent held-out reference", "ވަކި ރެފަރެންސް")}
              </label>
            )}
          </>
        )}
        <div className="corpus-fields">
          <label>
            {t("English text", "އިނގިރޭސި ޓެކްސްޓް")}
            <textarea
              name="en"
              dir="ltr"
              lang="en"
              value={en}
              onChange={(event) => setEn(event.target.value)}
              required
              maxLength={2000}
            />
          </label>
          <label>
            {t("Dhivehi text", "ދިވެހި ޓެކްސްޓް")}
            <textarea
              name="dv"
              dir="rtl"
              lang="dv"
              value={dv}
              onChange={(event) => setDv(event.target.value)}
              required
              maxLength={2000}
            />
          </label>
        </div>
        <details>
          <summary>{t("Normalized preview", "ނޯމަލައިޒް ޕްރިވިއު")}</summary>
          <div className="corpus-fields">
            {[en, dv].map((text, index) => (
              <p
                key={index}
                dir={index ? "rtl" : "ltr"}
                lang={index ? "dv" : "en"}
              >
                {text.normalize("NFC").replace(/\s+/g, " ").trim()}
              </p>
            ))}
          </div>
        </details>
        <div className="corpus-fields">
          <label>
            {t("Source anchor", "މަސްދަރުގެ ތަން")}
            <input
              name="anchor"
              defaultValue={value?.anchor}
              required
              maxLength={160}
            />
          </label>
          <label>
            {t("Domain", "ދާއިރާ")}
            <select name="domain" defaultValue={value?.domain ?? "general"}>
              <option value="general">{t("General", "ޢާންމު")}</option>
              <option value="legal">{t("Legal", "ޤާނޫނީ")}</option>
            </select>
          </label>
          <label>
            {t("Meaning or context", "މާނަ ނުވަތަ ސިޔާޤު")}
            <textarea
              name="meaning"
              defaultValue={value?.meaning}
              maxLength={1000}
            />
          </label>
          <label>
            {t("Variants or terminology", "ބަދަލު އިސްތިލާހު")}
            <textarea
              name="variants"
              defaultValue={value?.variants}
              maxLength={1000}
            />
          </label>
          <label>
            {t("English names, one per line", "އިނގިރޭސި ނަންތައް")}
            <textarea
              name="entitiesEn"
              defaultValue={value?.entitiesEn.join("\n")}
              maxLength={1515}
            />
          </label>
          <label>
            {t("Dhivehi names, one per line", "ދިވެހި ނަންތައް")}
            <textarea
              name="entitiesDv"
              defaultValue={value?.entitiesDv.join("\n")}
              maxLength={1515}
            />
          </label>
        </div>
        <label>
          {t("Contributor consent and rights evidence", "ހުށައެޅިފަރާތުގެ ހުއްދަ އަދި ހެކި")}
          <textarea
            name="consent"
            defaultValue={value?.consent}
            required
            maxLength={600}
          />
        </label>
        <label>
          {t("Alignment score (0–1)", "އެލައިންމަންޓް ސްކޯރ (0–1)")}
          <input
            name="alignment"
            type="number"
            min="0"
            max="1"
            step="0.01"
            required
            defaultValue={value?.alignment ?? 0}
          />
        </label>
        {!disabled && (
          <button type="submit" className="workspace-action">
            {t("Save draft", "ޑްރާފްޓް ސޭވްކުރޭ")}
          </button>
        )}
      </fieldset>
    </form>
  );
}

function ImportForm({
  sources,
  evaluator,
  pending,
  t,
  send,
}: {
  sources: Overview["sources"];
  evaluator: boolean;
  pending: boolean;
  t: Labels;
  send: Send;
}) {
  const [preview, setPreview] = useState<{ row: number; valid: boolean }[]>();
  const [approvedInput, setApprovedInput] = useState("");
  const [imported, setImported] = useState<number>();
  return (
    <form
      className="corpus-block"
      onChange={() => {
        setPreview(undefined);
        setApprovedInput("");
        setImported(undefined);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = {
          sourceId: get(form, "sourceId"),
          format: get(form, "format"),
          data: get(form, "data"),
          consent: get(form, "consent"),
          origin: get(form, "origin"),
          reference: evaluator,
        };
        const identity = JSON.stringify(body);
        const commit =
          identity === approvedInput &&
          Boolean(preview?.every((row) => row.valid));
        void send("imports", { ...body, commit }).then((result) => {
          if (!result) return;
          const parsed = result as {
            rows: { row: number; valid: boolean }[];
            imported: number;
          };
          if (commit) {
            setPreview(undefined);
            setApprovedInput("");
            setImported(parsed.imported);
          } else {
            setPreview(parsed.rows);
            setApprovedInput(identity);
          }
        });
      }}
    >
      <p>
        {t(
          "Paste up to 50 CSV or JSONL rows with fields en, dv, anchor and domain (legal or general). Import creates drafts.",
          "އެން، ޑިވީ، އެންކަރ އަދި ޑޮމެއިން ގެ 50 ރޯއަށްވުރެ ގިނަ ނުލާ.",
        )}
      </p>
      <SourcePicker sources={sources} t={t} />
      <label>
        {t("Import format", "އިމްޕޯޓް ފޯމެޓް")}
        <select name="format">
          <option>csv</option>
          <option>jsonl</option>
        </select>
      </label>
      <label>
        {t("Text origin", "ޓެކްސްޓްގެ އަސްލު")}
        <select name="origin">
          <option value="human">{t("Human-origin", "މީހެއް ލިޔުނު")}</option>
          <option value="machine">{t("AI-assisted draft", "އެއައި ޑްރާފްޓް")}</option>
          <option value="synthetic">{t("Synthetic fixture", "މިސާލު ޓެސްޓް")}</option>
        </select>
      </label>
      {evaluator && (
        <label className="check">
          <input name="reference" type="checkbox" checked disabled />
          {t("Independent held-out reference", "ވަކި ރެފަރެންސް")}
        </label>
      )}
      <label>
        {t("Contributor consent and rights evidence", "ހުށައެޅިފަރާތުގެ ހުއްދަ އަދި ހެކި")}
        <textarea name="consent" required maxLength={600} />
      </label>
      <label>
        {t("Import text", "އިމްޕޯޓް ޓެކްސްޓް")}
        <textarea name="data" required maxLength={100000} dir="auto" rows={6} />
      </label>
      {preview && (
        <ul>
          {preview.map((row) => (
            <li key={row.row}>
              <bdi>{row.row}</bdi> ·{" "}
              {row.valid
                ? t("Valid draft", "ޑްރާފްޓް ރަނގަޅު")
                : t("Invalid or duplicate row", "ރޯ ރަނގަޅެއްނޫން")}
            </li>
          ))}
        </ul>
      )}
      {imported !== undefined && (
        <p role="status">
          {t("Drafts imported", "ޑްރާފްޓް އިމްޕޯޓް ކުރި")} <bdi>{imported}</bdi>
        </p>
      )}
      <button type="submit" className="workspace-action" disabled={pending}>
        {preview?.every((row) => row.valid)
          ? t("Import drafts", "ޑްރާފްޓް އިމްޕޯޓްކުރޭ")
          : t("Preview import", "އިމްޕޯޓް ޕްރިވިއު")}
      </button>
    </form>
  );
}

type HistoryEvent = {
  actor_id: string;
  type: string;
  metadata?: { reason?: string; evidence?: string };
  created_at: string;
};
function RecordHistory({
  t,
  url,
  kind,
  version,
}: {
  t: Labels;
  url: string;
  kind: "rights" | "entries";
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<HistoryEvent[]>();
  const [versions, setVersions] = useState<
    { revision: number; actor_id: string }[]
  >([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    void fetch(url, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (abort.signal.aborted) return;
        setEvents(kind === "rights" ? data : data.events);
        setVersions(kind === "entries" ? data.versions : []);
        setFailed(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setEvents(undefined);
          setVersions([]);
          setFailed(true);
        }
      });
    return () => abort.abort();
  }, [open, url, kind, version]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("View history", "ތާރީޚު ބައްލަވާ")}</summary>
      {failed && <p role="alert">{t("History is unavailable.", "ތާރީޚު ނުލިބޭ.")}</p>}
      {events?.length === 0 && versions.length === 0 && (
        <p>{t("No recorded changes.", "ބަދަލެއް ނެތް.")}</p>
      )}
      <ul>
        {versions.map((item) => (
          <li key={item.revision}>
            {t("Revision", "ރިވިޝަން")} <bdi>{item.revision}</bdi> ·{" "}
            <bdi>{item.actor_id}</bdi>
          </li>
        ))}
        {events?.map((event, index) => (
          <li key={index}>
            <bdi>{event.type}</bdi> · <bdi>{event.actor_id}</bdi>
            {event.metadata?.reason && (
              <>
                {" "}
                · <bdi>{event.metadata.reason}</bdi>
              </>
            )}
            {event.metadata?.evidence && (
              <>
                {" "}
                · <bdi>{event.metadata.evidence}</bdi>
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
