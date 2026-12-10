import { ConnectionsPanel } from "./connections.js";
import { Link, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ingestionJobSchema,
  privateDocumentListSchema,
  privateDocumentSchema,
} from "../../../packages/contracts/src/index.js";
import type {
  Preferences,
  Workspace,
} from "../../../packages/contracts/src/index.js";
import type { z } from "zod";

const labels = {
  en: {
    heading: "Private library",
    file: "PDF or text file",
    upload: "Upload",
    uploading: "Uploading",
    loading: "Loading documents",
    empty: "No private documents.",
    error: "The library is temporarily unavailable.",
    failedUpload: "Upload failed. Check the file and try again.",
    open: "View extracted text",
    download: "Download original",
    more: "More documents",
    noExtraction: "No extraction record.",
    refresh: "Refresh extraction",
    page: "Page",
    line: "Line",
    queued: "Waiting for extraction",
    processing: "Extracting text",
    ready: "Extraction complete",
    needs_ocr: "This PDF needs OCR.",
    failed: "Extraction failed.",
  },
  dv: {
    heading: "ޕްރައިވެޓް ލައިބްރަރީ",
    file: "ޕީޑީއެފް ނުވަތަ ޓެކްސްޓް ފައިލް",
    upload: "އަޕްލޯޑް",
    uploading: "އަޕްލޯޑް ކުރަނީ",
    loading: "ލިޔުންތައް ލޯޑު ކުރަނީ",
    empty: "ލިޔުން ނެތް.",
    error: "ލައިބްރަރީ ހުޅުވެން ނެތް.",
    failedUpload: "އަޕްލޯޑް ނުވި. އަލުން މަސައްކަތް ކުރޭ.",
    open: "ޓެކްސްޓް ބައްލަވާ",
    download: "ފައިލް ޑައުންލޯޑް",
    more: "އިތުރު ލިޔުންތައް",
    noExtraction: "ނެރުނު ޓެކްސްޓް ނެތް.",
    refresh: "އަލުން ބައްލަވާ",
    page: "ޞަފްޙާ",
    line: "ލައިން",
    queued: "އިންތިޒާރުގައި",
    processing: "ޓެކްސްޓް ނަގަނީ",
    ready: "ޓެކްސްޓް ނަގާފި",
    needs_ocr: "މި ފައިލަށް އޯސީއާރު ބޭނުން.",
    failed: "ޓެކްސްޓް ނެގެން ނެތް.",
  },
};

type Document = z.infer<typeof privateDocumentListSchema>[number];
type Job = z.infer<typeof ingestionJobSchema>;

export function PrivateLibrary({
  workspace,
  locale,
  documentId: selected,
}: {
  workspace: Workspace;
  locale: Preferences["locale"];
  documentId?: string;
}) {
  const copy = labels[locale];
  const base = `/api/v1/workspaces/${workspace.id}/documents`;
  const [available, setAvailable] = useState<boolean>();
  const [documents, setDocuments] = useState<Document[]>();
  const [detail, setDetail] = useState<Document>();
  const [detailDenied, setDetailDenied] = useState<string>();
  const document = detail?.id === selected ? detail : undefined;
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    fetch(`${base}/${encodeURIComponent(selected)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const current = privateDocumentSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          setDetail(current);
          setDetailDenied(undefined);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDetail(undefined);
          setDetailDenied(selected);
        }
      });
    return () => controller.abort();
  }, [base, selected]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<"error" | "failedUpload">();
  const [progress, setProgress] = useState<number>();
  const navigate = useNavigate();
  const [extraction, setJob] = useState<{
    id: string;
    value: Job | "missing";
  }>();
  const job = extraction?.id === selected ? extraction?.value : undefined;
  const [refresh, setRefresh] = useState(0);
  const [cursor, setCursor] = useState<string>();
  const upload = useRef<XMLHttpRequest | undefined>(undefined);
  const retry = useRef<{ file: File; key: string } | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${base}/ingestion`, { signal: controller.signal })
      .then((response) => {
        if (response.status === 404) return setAvailable(false);
        if (!response.ok) throw new Error();
        setAvailable(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("error");
      });
    return () => {
      controller.abort();
      upload.current?.abort();
    };
  }, [base]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${base}?limit=25${cursor ? `&after=${cursor}` : ""}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const rows = privateDocumentListSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setDocuments((previous) =>
          cursor ? [...(previous ?? []), ...rows] : rows,
        );
        setHasMore(rows.length === 25);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("error");
      });
    return () => controller.abort();
  }, [base, cursor, refresh]);

  useEffect(() => {
    if (!selected) return;
    const documentId = selected;
    const id = encodeURIComponent(documentId);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    async function check() {
      try {
        const response = await fetch(`${base}/${id}/ingestion`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 404)
          return setJob({ id: documentId, value: "missing" });
        if (!response.ok) {
          setJob(undefined);
          throw new Error();
        }
        const next = ingestionJobSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setJob({ id: documentId, value: next });
        if (
          (next.status === "queued" || next.status === "processing") &&
          ++checks < 30
        ) {
          timer = setTimeout(() => void check(), 1000);
        }
      } catch {
        if (!controller.signal.aborted) setError("error");
      }
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [base, selected, refresh]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (upload.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const input = form.elements.namedItem("file");
    const file =
      input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) {
      setError("failedUpload");
      return;
    }
    const current = retry.current;
    const key = current?.file === file ? current.key : crypto.randomUUID();
    retry.current = { file, key };
    setError(undefined);
    setProgress(0);
    const request = new XMLHttpRequest();
    upload.current = request;
    request.open("POST", base);
    request.setRequestHeader("Idempotency-Key", key);
    request.timeout = 45_000;
    request.upload.onprogress = (e) => {
      if (e.lengthComputable)
        setProgress(Math.round((100 * e.loaded) / e.total));
    };
    request.onloadend = () => {
      if (upload.current !== request) return;
      upload.current = undefined;
      setProgress(undefined);
    };
    request.onabort = () => {
      upload.current = undefined;
    };
    request.onerror = request.ontimeout = () => setError("failedUpload");
    request.onload = () => {
      try {
        if (request.status !== 202) throw new Error();
        const result: { documentId?: string } = JSON.parse(
          request.responseText,
        );
        if (!result.documentId) throw new Error();
        void navigate(`/library/${result.documentId}`);
        setJob(undefined);
        setCursor(undefined);
        setRefresh((value) => value + 1);
        retry.current = undefined;
        form.reset();
      } catch {
        setError("failedUpload");
      }
    };
    request.send(data);
  }

  const canUpload = ["editor", "owner", "admin"].includes(workspace.role);
  return (
    <section aria-labelledby="library-heading" className="private-library">
      <h1 id="library-heading">{copy.heading}</h1>
      {error && <p role="alert">{copy[error]}</p>}
      {available && canUpload && (
        <form onSubmit={submit}>
          <label>
            {copy.file}
            <input
              name="file"
              type="file"
              accept=".pdf,.txt"
              required
              disabled={progress !== undefined}
            />
          </label>
          <button
            className="workspace-action"
            type="submit"
            disabled={progress !== undefined}
          >
            {copy.upload}
          </button>
          {progress !== undefined && (
            <progress aria-label={copy.uploading} max={100} value={progress} />
          )}
        </form>
      )}
      {!documents && !error && <p>{copy.loading}</p>}
      {documents?.length === 0 && <p>{copy.empty}</p>}
      <ul>
        {documents?.map((document) => (
          <li key={document.id}>
            <bdi>{locale === "dv" ? document.titleDv : document.titleEn}</bdi>
            <Link className="workspace-action" to={`/library/${document.id}`}>
              {copy.open}
            </Link>
            {document.version && (
              <a href={`${base}/${document.id}/download`}>{copy.download}</a>
            )}
          </li>
        ))}
      </ul>
      {hasMore && (
        <button
          className="workspace-action"
          type="button"
          onClick={() => setCursor(documents?.at(-1)?.id)}
        >
          {copy.more}
        </button>
      )}
      {selected && (
        <section className="library-extraction" aria-label={copy.open}>
          {detailDenied === selected && <p role="alert">{copy.error}</p>}
          {document && (
            <>
              <h2>
                <bdi>
                  {locale === "dv" ? document.titleDv : document.titleEn}
                </bdi>
              </h2>
              <p className="muted">
                <time dateTime={document.createdAt}>
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                  }).format(new Date(document.createdAt))}
                </time>
                {" · "}
                {document.visibility === "restricted"
                  ? locale === "dv"
                    ? "ޚާއްޞަ"
                    : "Restricted"
                  : locale === "dv"
                    ? "ވާކްސްޕޭސް"
                    : "Workspace"}
              </p>
            </>
          )}
          {document && (
            <ConnectionsPanel
              key={selected}
              workspaceId={workspace.id}
              documentId={selected}
              t={(en, dv) => (locale === "dv" ? dv : en)}
              canCreate={Boolean(
                job && job !== "missing" && job.status === "ready",
              )}
            />
          )}
          {job === "missing" && <p role="status">{copy.noExtraction}</p>}
          {detailDenied !== selected && job && job !== "missing" && (
            <>
              <p role="status">{copy[job.status]}</p>
              {(job.status === "queued" || job.status === "processing") && (
                <button
                  className="workspace-action"
                  type="button"
                  onClick={() => {
                    setCursor(undefined);
                    setRefresh((value) => value + 1);
                  }}
                >
                  {copy.refresh}
                </button>
              )}
              {job.version && (
                <a href={`${base}/${selected}/download`}>{copy.download}</a>
              )}
              {job.status === "ready" && (
                <Link to={`/translator/${selected}`}>
                  {locale === "dv" ? "ތަރުޖަމާ" : "Translate document"}
                </Link>
              )}
              {job.anchors
                ?.filter((anchor) => anchor.text.trim())
                .map((anchor) => (
                  <div key={anchor.number}>
                    <h3>
                      {copy[anchor.kind]} <bdi>{anchor.number}</bdi>
                    </h3>
                    <pre dir="auto">{anchor.text}</pre>
                  </div>
                ))}
            </>
          )}
        </section>
      )}
    </section>
  );
}
