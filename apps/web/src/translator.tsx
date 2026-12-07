import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ingestionJobSchema,
  privateDocumentListSchema,
  translationDraftSchema,
  translationLanguageSchema,
} from "../../../packages/contracts/src/index.js";
import type {
  Preferences,
  Workspace,
} from "../../../packages/contracts/src/index.js";
import type { z } from "zod";

type Job = z.infer<typeof ingestionJobSchema>;
type Document = z.infer<typeof privateDocumentListSchema>[number];
type Language = z.infer<typeof translationLanguageSchema>;
type Draft = z.infer<typeof translationDraftSchema>;

export function Translator({
  workspace,
  locale,
  documentId,
}: {
  workspace: Workspace;
  locale: Preferences["locale"];
  documentId?: string;
}) {
  const dv = locale === "dv";
  const t = (en: string, dh: string) => (dv ? dh : en);
  const navigate = useNavigate();
  const base = `/api/v1/workspaces/${workspace.id}/documents`;
  const [documents, setDocuments] = useState<Document[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [next, setNext] = useState<string>();
  const [job, setJob] = useState<Job>();
  const [sourceDenied, setSourceDenied] = useState(false);
  const [enabled, setEnabled] = useState<boolean>();
  const [error, setError] = useState(false);
  const [source, setSource] = useState<Language>("en");
  const [anchorNumber, setAnchorNumber] = useState<number>();
  useEffect(() => {
    const abort = new AbortController();
    fetch(`${base}?limit=25${cursor ? "&after=" + cursor : ""}`, {
      signal: abort.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const rows = privateDocumentListSchema.parse(await response.json());
        if (abort.signal.aborted) return;
        setDocuments((current) => (cursor ? [...current, ...rows] : rows));
        setNext(rows.length === 25 ? rows.at(-1)?.id : undefined);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [base, cursor]);

  useEffect(() => {
    const abort = new AbortController();
    void fetch(`${base}/translation`, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) return setEnabled(false);
        const status: { enabled?: unknown } = await response.json();
        if (!abort.signal.aborted) setEnabled(status.enabled === true);
      })
      .catch(() => {
        if (!abort.signal.aborted) setEnabled(false);
      });
    if (documentId) {
      void fetch(`${base}/${encodeURIComponent(documentId)}/ingestion`, {
        signal: abort.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          const result = ingestionJobSchema.parse(await response.json());
          if (!abort.signal.aborted) {
            setJob(result);
            const text =
              result.anchors?.find((item) => item.text.trim())?.text ?? "";
            setSource(/[\u0780-\u07bf]/u.test(text) ? "dv" : "en");
          }
        })
        .catch(() => {
          if (!abort.signal.aborted) setError(true);
        });
    }
    return () => abort.abort();
  }, [base, documentId]);

  useEffect(() => {
    if (!documentId) return;
    const id = encodeURIComponent(documentId);
    const abort = new AbortController();
    async function verifyAccess() {
      try {
        const response = await fetch(`${base}/${id}/ingestion`, {
          signal: abort.signal,
        });
        if (
          !abort.signal.aborted &&
          (response.status === 401 || response.status === 404)
        ) {
          setJob(undefined);
          setSourceDenied(true);
        }
      } catch {
        // The draft endpoint still rechecks access on every request.
      }
    }
    window.addEventListener("focus", verifyAccess);
    return () => {
      abort.abort();
      window.removeEventListener("focus", verifyAccess);
    };
  }, [base, documentId]);

  const anchors =
    job?.status === "ready"
      ? job.anchors?.filter((item) => item.text.trim())
      : undefined;
  const anchor =
    anchors?.find((item) => item.number === anchorNumber) ?? anchors?.[0];
  const target = source === "en" ? "dv" : "en";
  const direction = (lang: Language) => (lang === "dv" ? "rtl" : "ltr");
  const label = (lang: Language) => (lang === "dv" ? "ދިވެހި" : "English");
  return (
    <>
      <h1>{t("Translator", "ތަރުޖަމާ")}</h1>
      {error && (
        <p role="alert">
          {t(
            "The selected document or document list is unavailable.",
            "ހޮވާފައިވާ ލިޔުން ނުލިބުނު.",
          )}
        </p>
      )}
      {enabled === false && (
        <p role="status">
          {t(
            "Draft generation is unavailable. The local model is under evaluation.",
            "ޑްރާފްޓް ނުލިބޭ. ލޯކަލް މޮޑެލް ބަލަނީ.",
          )}
        </p>
      )}
      {enabled && (
        <p>
          {t(
            "Local evaluation only. Use synthetic documents.",
            "ލޯކަލް ޓެސްޓަށް އެކަނި. މިސާލު ލިޔުން ބޭނުންކުރޭ.",
          )}
        </p>
      )}
      <div className="translation-controls">
        <label>
          {t("Document", "ލިޔުން")}
          <select
            value={documentId ?? ""}
            onChange={(event) => {
              void navigate(
                event.target.value
                  ? `/translator/${event.target.value}`
                  : "/translator",
              );
            }}
          >
            <option value="">{t("Select a document", "ލިޔުމެއް ހޮވާ")}</option>
            {documentId &&
              !documents.some((document) => document.id === documentId) && (
                <option value={documentId}>
                  {t("Linked document", "ލިންކުކުރެވުނު ލިޔުން")}
                </option>
              )}
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {dv ? document.titleDv : document.titleEn}
              </option>
            ))}
          </select>
        </label>
        {next && (
          <button className="workspace-action" onClick={() => setCursor(next)}>
            {t("More documents", "އިތުރު ލިޔުންތައް")}
          </button>
        )}
        <Link to="/library">
          {t("Upload or open a document in Library", "ލައިބްރަރީގައި ލިޔުން ހުޅުވާ")}
        </Link>
        {job && !anchor && (
          <p>
            {t(
              "This document needs usable extracted text before translation.",
              "ތަރުޖަމާއަށް ނެރުނު ޓެކްސްޓް ބޭނުންވޭ.",
            )}
          </p>
        )}
        {anchor && (
          <>
            <label>
              {t("Source language", "އަސްލު ބަސް")}
              <select
                value={source}
                onChange={(event) =>
                  setSource(translationLanguageSchema.parse(event.target.value))
                }
              >
                <option value="en" lang="en">
                  English
                </option>
                <option value="dv" lang="dv">
                  ދިވެހި
                </option>
              </select>
            </label>
            <label>
              {t("Target language", "ތަރުޖަމާގެ ބަސް")}
              <select
                value={target}
                onChange={(event) =>
                  setSource(event.target.value === "en" ? "dv" : "en")
                }
              >
                <option value="en" lang="en">
                  English
                </option>
                <option value="dv" lang="dv">
                  ދިވެހި
                </option>
              </select>
            </label>
            <label>
              {t("Source anchor", "އަސްލު ތަން")}
              <select
                value={anchor.number}
                onChange={(event) =>
                  setAnchorNumber(Number(event.target.value))
                }
              >
                {anchors?.map((item) => (
                  <option key={item.number} value={item.number}>
                    {item.kind === "page" ? t("Page", "ޞަފްޙާ") : t("Line", "ލައިން")}{" "}
                    {item.number}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {sourceDenied && (
        <p role="alert">{t("Document access has ended.", "ލިޔުމަށް އެކްސެސް ނެތް.")}</p>
      )}
      {!sourceDenied && anchor && job?.version && (
        <div className="translation-panes">
          <section>
            <h2>
              {t("Source", "އަސްލު")} · <bdi lang={source}>{label(source)}</bdi>
            </h2>
            <pre lang={source} dir={direction(source)}>
              {anchor.text}
            </pre>
          </section>
          <section>
            <h2>
              {t("Translation draft", "ތަރުޖަމާ ޑްރާފްޓް")} ·{" "}
              <bdi lang={target}>{label(target)}</bdi>
            </h2>
            {enabled ? (
              <DraftPane
                key={`${job.version}/${anchor.number}/${source}`}
                url={`${base}/${documentId}/translation/${job.version}/${anchor.number}/${source}`}
                target={target}
                locale={locale}
                role={workspace.role}
                revoke={() => {
                  setSourceDenied(true);
                  setJob(undefined);
                }}
                eligible={anchor.text.trim().length <= 2000}
              />
            ) : (
              <p>{t("Draft generation is unavailable.", "ޑްރާފްޓް ނުލިބޭ.")}</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function DraftPane({
  url,
  target,
  locale,
  role,
  eligible,
  revoke,
}: {
  url: string;
  target: Language;
  locale: Preferences["locale"];
  role: Workspace["role"];
  eligible: boolean;
  revoke: () => void;
}) {
  const t = (en: string, dh: string) => (locale === "dv" ? dh : en);
  const [draft, setDraft] = useState<Draft>();
  const [text, setText] = useState("");
  const [reload, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [denied, setDenied] = useState(false);
  const onRevoke = useRef(revoke);
  useEffect(() => {
    const abort = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function read() {
      try {
        const response = await fetch(url, { signal: abort.signal });
        if (abort.signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setLoaded(true);
          setDraft(undefined);
          setText("");
          setDenied(true);
          onRevoke.current();
          return;
        }
        if (response.status === 204) {
          setLoaded(true);
          setDraft(undefined);
          setText("");
          return;
        }
        if (!response.ok) throw new Error();
        const next = translationDraftSchema.parse(await response.json());
        if (abort.signal.aborted) return;
        setLoaded(true);
        setDenied(false);
        setDraft(next);
        setText(next.text ?? "");
        if (
          (next.status === "queued" || next.status === "processing") &&
          ++attempts < 30
        )
          timeout = setTimeout(() => void read(), 1500);
      } catch {
        if (!abort.signal.aborted) {
          setDraft(undefined);
          setText("");
          setError(true);
        }
      }
    }
    void read();
    return () => {
      abort.abort();
      clearTimeout(timeout);
    };
  }, [url, reload]);
  async function write(method: "POST" | "PATCH", reviewed = false) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        url,
        method === "POST"
          ? { method }
          : {
              method,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                revision: draft?.revision,
                text,
                reviewed,
              }),
            },
      );
      if (response.status === 401) {
        onRevoke.current();
        setDraft(undefined);
        setText("");
        setDenied(true);
      }
      if (!response.ok) throw new Error();
      refresh((value) => value + 1);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const canWrite = role !== "viewer";
  const canReview = ["owner", "admin", "reviewer"].includes(role);
  return (
    <>
      {!loaded && !error && <p>{t("Loading draft", "ޑްރާފްޓް ލޯޑު ކުރަނީ")}</p>}
      {error && (
        <p role="alert">
          {t(
            "The draft could not be loaded or saved. Refresh to check the latest revision.",
            "ޑްރާފްޓް ނުލިބުނު. އަލުން ބައްލަވާ.",
          )}
        </p>
      )}
      {loaded &&
        !draft &&
        !denied &&
        (canWrite && eligible ? (
          <button
            className="workspace-action"
            disabled={busy}
            onClick={() => void write("POST")}
          >
            {t("Generate draft", "ޑްރާފްޓް ހަދާ")}
          </button>
        ) : (
          <p>
            {t(
              "Draft generation is unavailable for this selection.",
              "މި ތަނަށް ޑްރާފްޓް ނުލިބޭ.",
            )}
          </p>
        ))}
      {draft?.status === "failed" && (
        <p>{t("Translation failed.", "ތަރުޖަމާ ނުވި.")}</p>
      )}
      {(draft?.status === "queued" || draft?.status === "processing") && (
        <p role="status">{t("Translation in progress", "ތަރުޖަމާ ކުރަނީ")}</p>
      )}
      {draft?.status === "ready" && (
        <>
          <p role="status">
            {draft.reviewed
              ? t("Human reviewed", "ބަލާފައި")
              : t("Unreviewed draft", "ބަލާފައި ނުވާ ޑްރާފްޓް")}
          </p>
          <label>
            {t("Draft text", "ޑްރާފްޓް ޓެކްސްޓް")}
            <textarea
              lang={target}
              dir={target === "dv" ? "rtl" : "ltr"}
              value={text}
              readOnly={!canWrite}
              maxLength={8000}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <div className="action-row">
            {canWrite && (
              <button
                className="workspace-action"
                disabled={busy || !text.trim() || text === draft.text}
                onClick={() => void write("PATCH")}
              >
                {t("Save draft", "ޑްރާފްޓް ސޭވްކުރޭ")}
              </button>
            )}
            {canReview && (
              <button
                className="workspace-action"
                disabled={
                  busy ||
                  !text.trim() ||
                  (draft.reviewed && text === draft.text)
                }
                onClick={() => void write("PATCH", true)}
              >
                {t("Mark reviewed", "ބަލާފައިވާގޮތަށް")}
              </button>
            )}
          </div>
        </>
      )}
      {(error ||
        (draft && ["queued", "processing"].includes(draft.status))) && (
        <button
          className="workspace-action"
          disabled={busy}
          onClick={() => {
            setError(false);
            refresh((value) => value + 1);
          }}
        >
          {t("Refresh draft", "ޑްރާފްޓް އަލުން ބައްލަވާ")}
        </button>
      )}
    </>
  );
}
