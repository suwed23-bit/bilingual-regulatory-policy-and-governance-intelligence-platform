import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { privateDocumentListSchema } from "../../../packages/contracts/src/index.js";
import type {
  Preferences,
  Workspace,
} from "../../../packages/contracts/src/index.js";
import type { z } from "zod";

export function Home({
  workspace,
  locale,
}: {
  workspace?: Workspace;
  locale: Preferences["locale"];
}) {
  const dv = locale === "dv";
  const [documents, setDocuments] = useState<
    z.infer<typeof privateDocumentListSchema>
  >([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const id = workspace?.id;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    fetch(`/api/v1/workspaces/${id}/documents?order=recent&limit=5`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const rows = privateDocumentListSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setDocuments(
          rows
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 5),
        );
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [id]);
  return (
    <>
      <h1>{dv ? "މައި ޞަފްޙާ" : "Home"}</h1>
      <div className="action-row">
        <Link className="workspace-action" to="/translator">
          {dv ? "ލިޔުން ތަރުޖަމާ ކުރޭ" : "Translate document"}
        </Link>
        <Link className="primary-action" to="/library/add">
          {dv ? "މައުލޫމާތު އިތުރުކުރަން" : "Add knowledge"}
        </Link>
      </div>
      {workspace && (
        <section>
          <h2>{dv ? "ފަހުގެ ލިޔުންތައް" : "Recent documents"}</h2>
          {status === "loading" && (
            <p>{dv ? "ލިޔުންތައް ލޯޑު ކުރަނީ" : "Loading documents"}</p>
          )}
          {status === "error" && (
            <p role="alert">
              {dv ? "ލިޔުންތައް ނުލިބުނު" : "Documents are unavailable."}
            </p>
          )}
          {status === "ready" && documents.length === 0 && (
            <p>{dv ? "ލިޔުން ނެތް" : "No documents in this workspace."}</p>
          )}
          <ul className="recent-list">
            {documents.map((document) => (
              <li key={document.id}>
                <Link to={`/library/${document.id}`}>
                  <bdi>{dv ? document.titleDv : document.titleEn}</bdi>
                </Link>
                {!document.version && (
                  <span className="muted">
                    {dv ? "ފައިލު ތައްޔާރުނުވޭ" : "Original pending"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
