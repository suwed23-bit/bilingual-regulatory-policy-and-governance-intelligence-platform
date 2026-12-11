import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import {
  knowledgeCategory,
  knowledgeDraft,
  knowledgeSummary,
  knowledgeVersion,
} from "../../../packages/contracts/src/knowledge.js";

type Draft = z.infer<typeof knowledgeDraft>;
const categories = {
  law: ["Laws", "ޤާނޫނުތައް"],
  regulation: ["Regulations", "ގަވާއިދުތައް"],
  guideline: ["Guidelines", "މަގުދައްކާ އުސޫލުތައް"],
  standard: ["Standards", "މިންގަނޑުތައް"],
} as const;
const metadata = [
  ["title", "Title", "ސުރުޚީ"],
  ["instrumentNumber", "Instrument number", "ނަންބަރު"],
  ["issuer", "Issuer", "ނެރުނު ފަރާތް"],
  ["jurisdiction", "Jurisdiction", "އިޚްތިސާސް"],
  ["edition", "Edition", "ނުސްޚާ"],
  ["effectiveDate", "Effective date", "ތަންފީޒު ތާރީޚް"],
  ["sourceUrl", "Source URL", "މަސްދަރު ލިންކު"],
  ["provenance", "Source notes", "މަސްދަރުގެ ނޯޓު"],
] as const;
type Props = { workspaceId: string; dv: boolean };
const endpoint = (workspaceId: string) =>
  `/api/v1/workspaces/${workspaceId}/knowledge`;

export function KnowledgeLibrary({ workspaceId, dv }: Props) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [rows, setRows] = useState<z.infer<typeof knowledgeSummary>[]>();
  const [failure, setFailure] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search });
    if (category) params.set("category", category);
    fetch(`${endpoint(workspaceId)}?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = knowledgeSummary.array().parse(await response.json());
        if (!controller.signal.aborted) {
          setRows(data);
          setFailure(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailure(true);
      });
    return () => controller.abort();
  }, [workspaceId, search, category]);
  return (
    <section>
      <h2>{dv ? "ޤާނޫނީ މައުލޫމާތު" : "Knowledge library"}</h2>
      <div className="action-row">
        {knowledgeCategory.options.map((value) => (
          <Link key={value} to={`/library/add?category=${value}`}>
            {dv
              ? `${categories[value][1]} އިތުރުކުރަން`
              : ["Add Law", "Add Regulation", "Add Guideline", "Add Standard"][
                  knowledgeCategory.options.indexOf(value)
                ]}
          </Link>
        ))}
      </div>
      <form
        className="action-row"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(query);
        }}
      >
        <label>
          {dv ? "ހޯދާ" : "Search knowledge"}{" "}
          <input
            value={query}
            maxLength={120}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          {dv ? "ބައި" : "Category"}{" "}
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">{dv ? "ހުރިހާ" : "All"}</option>
            {knowledgeCategory.options.map((value) => (
              <option key={value} value={value}>
                {categories[value][Number(dv)]}
              </option>
            ))}
          </select>
        </label>
        <button>{dv ? "ހޯދާ" : "Search"}</button>
      </form>
      {failure ? (
        <p role="status">
          {dv
            ? "މައުލޫމާތު ނުލިބުނު"
            : "Text library unavailable. Open Add for setup details."}
        </p>
      ) : rows ? (
        <ul>
          {rows.map((entry) => (
            <li key={entry.id}>
              <Link to={`/library/knowledge/${entry.id}`}>
                <bdi>{entry.title}</bdi>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{dv ? "ލޯޑު ކުރަނީ" : "Loading knowledge…"}</p>
      )}
      {!failure && rows?.length === 0 && (
        <p>{dv ? "ނަތީޖާ ނެތް" : "No matching knowledge entries."}</p>
      )}
    </section>
  );
}

export function KnowledgeEditor({ workspaceId, dv }: Props) {
  const { id } = useParams();
  const navigate = useNavigate();
  const t = (en: string, dhivehi: string) => (dv ? dhivehi : en);
  const [revision, setRevision] = useState(0);
  const [originalText, setOriginalText] = useState("");
  const [ready, setReady] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<Draft>(() => ({
    category:
      knowledgeCategory.safeParse(
        new URLSearchParams(location.search).get("category"),
      ).data ?? "law",
    title: "",
    language: dv ? "dv" : "en",
    text: "",
    provisions: [],
    instrumentNumber: "",
    issuer: "",
    jurisdiction: "",
    edition: "",
    effectiveDate: "",
    sourceUrl: "",
    provenance: "",
  }));
  const base = endpoint(workspaceId);
  useEffect(() => {
    const controller = new AbortController();
    const url = id ? `${base}/${id}` : `${base}/readiness`;
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (id) {
          const entry = knowledgeVersion.parse(data);
          setOriginalText(entry.originalText);
          setDraft(entry.draft);
          setRevision(entry.revision);
          setReady("READY");
        } else {
          setReady(
            z
              .object({
                reason: z.enum([
                  "READY",
                  "OWNER_REQUIRED",
                  "SCHEMA_UNAVAILABLE",
                ]),
              })
              .parse(data).reason,
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setReady("UNAVAILABLE");
      });
    return () => controller.abort();
  }, [base, id]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const parsed = knowledgeDraft.safeParse(draft);
    if (!parsed.success || !originalText.trim() || !draft.text.trim()) {
      setError("INVALID");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(id ? `${base}/${id}` : base, {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          id
            ? { draft: parsed.data, expectedRevision: revision }
            : { draft: parsed.data, originalText },
        ),
      });
      if (response.status === 409) {
        setError("CONFLICT");
        return;
      }
      if (!response.ok) throw new Error();
      const saved = z
        .object({ id: z.uuid(), revision: z.int() })
        .parse(await response.json());
      if (id) setRevision(saved.revision);
      else void navigate(`/library/knowledge/${saved.id}`, { replace: true });
    } catch {
      setError("FAILED");
    } finally {
      setSaving(false);
    }
  }
  const active = draft.provisions.find((item) => item.id === selected);
  return (
    <section className="knowledge-page">
      <Link to="/library">{t("Back to Library", "ލައިބްރަރީއަށް")}</Link>
      <h1>
        {id
          ? draft.title || t("Knowledge entry", "މައުލޫމާތު")
          : t("Add knowledge", "މައުލޫމާތު އިތުރުކުރަން")}
      </h1>
      {ready !== "READY" ? (
        <p role="status">
          {ready === "OWNER_REQUIRED"
            ? t(
                "An active workspace owner can add private text.",
                "މި މަސައްކަތް ކުރެވޭނީ ވޯކްސްޕޭސްގެ ވެރިޔާއަށް.",
              )
            : ready === "SCHEMA_UNAVAILABLE"
              ? t(
                  "The text library database setup is incomplete.",
                  "ޑޭޓާބޭސް ތައްޔާރު ނުވޭ.",
                )
              : ready
                ? t("The entry or text library is unavailable.", "މައުލޫމާތު ނުލިބުނު.")
                : t("Checking access…", "ހުއްދަ ބަލަނީ…")}
        </p>
      ) : (
        <>
          <p>
            {t(
              "Private manual source · authority unverified",
              "އަމިއްލަ މަސްދަރު · ތަސްދީޤު ނުކުރެވޭ",
            )}
            {revision > 0 && ` · ${t("Revision", "ނުސްޚާ")} ${revision}`}
          </p>
          {revision > 0 && (
            <details open>
              <summary>
                {t("Read saved text and outline", "ލިޔުން އަދި މާއްދާތައް")}
              </summary>
              <ul>
                {draft.provisions.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => setSelected(item.id)}>
                      <bdi>{item.number}</bdi>
                    </button>
                  </li>
                ))}
              </ul>
              {active && (
                <p
                  className="knowledge-text"
                  lang={draft.language}
                  dir={draft.language === "dv" ? "rtl" : "ltr"}
                >
                  {draft.text.slice(active.start, active.end)}
                </p>
              )}
              <p
                className="knowledge-text"
                lang={draft.language}
                dir={draft.language === "dv" ? "rtl" : "ltr"}
              >
                {draft.text}
              </p>
            </details>
          )}
          <form
            className="knowledge-form"
            onSubmit={(event) => void save(event)}
          >
            <fieldset disabled={saving}>
              <label>
                {t("Category", "ބައި")}{" "}
                <select
                  value={draft.category}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      category: knowledgeCategory.parse(event.target.value),
                    })
                  }
                >
                  {knowledgeCategory.options.map((value) => (
                    <option key={value} value={value}>
                      {categories[value][Number(dv)]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Text language", "ލިޔުމުގެ ބަސް")}{" "}
                <select
                  value={draft.language}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      language: event.target.value === "dv" ? "dv" : "en",
                    })
                  }
                >
                  <option value="en">English</option>
                  <option value="dv">ދިވެހި</option>
                </select>
              </label>
              {metadata.map(([key, en, dhivehi]) => (
                <label key={key}>
                  {t(en, dhivehi)}{" "}
                  <input
                    dir="auto"
                    value={draft[key]}
                    required={key === "title"}
                    type={
                      key === "effectiveDate"
                        ? "date"
                        : key === "sourceUrl"
                          ? "url"
                          : "text"
                    }
                    onChange={(event) =>
                      setDraft({ ...draft, [key]: event.target.value })
                    }
                  />
                </label>
              ))}
              {id ? (
                <details>
                  <summary>{t("Original pasted text", "އަސްލު ލިޔުން")}</summary>
                  <p className="knowledge-text" dir="auto">
                    {originalText}
                  </p>
                </details>
              ) : (
                <label>
                  {t("Paste original text", "އަސްލު ލިޔުން ޖަހާ")}{" "}
                  <textarea
                    required
                    maxLength={60000}
                    dir="auto"
                    rows={5}
                    value={originalText}
                    onChange={(event) => {
                      const text = event.target.value;
                      if (draft.text === originalText)
                        setDraft({ ...draft, text });
                      setOriginalText(text);
                    }}
                  />
                </label>
              )}
              <label>
                {t("Editable full text", "ބަދަލުކުރެވޭ ލިޔުން")}{" "}
                <textarea
                  required
                  id="knowledge-text"
                  maxLength={60000}
                  dir={draft.language === "dv" ? "rtl" : "ltr"}
                  rows={8}
                  value={draft.text}
                  onChange={(event) =>
                    setDraft({ ...draft, text: event.target.value })
                  }
                />
              </label>
              <button
                type="button"
                disabled={draft.provisions.length >= 300}
                onClick={() => {
                  const textarea =
                    document.querySelector<HTMLTextAreaElement>(
                      "#knowledge-text",
                    );
                  if (
                    !textarea ||
                    textarea.selectionStart === textarea.selectionEnd
                  ) {
                    setError("SELECT");
                    return;
                  }
                  const item = {
                    id: crypto.randomUUID(),
                    number: String(draft.provisions.length + 1),
                    parentId: null,
                    start: textarea.selectionStart,
                    end: textarea.selectionEnd,
                  };
                  setDraft({
                    ...draft,
                    provisions: [...draft.provisions, item],
                  });
                  setError("");
                }}
              >
                {t("Add selected text as provision", "ހޮވާފައިވާ ލިޔުން މާއްދާއަކަށް")}
              </button>
              {draft.provisions.map((item, index) => (
                <fieldset key={item.id}>
                  <legend>
                    {t("Provision", "މާއްދާ")} {index + 1}
                  </legend>
                  <label>
                    {t("Number", "ނަންބަރު")}{" "}
                    <input
                      value={item.number}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          provisions: draft.provisions.map((row) =>
                            row.id === item.id
                              ? { ...row, number: event.target.value }
                              : row,
                          ),
                        })
                      }
                    />
                  </label>
                  {(["start", "end"] as const).map((key) => (
                    <label key={key}>
                      {key === "start"
                        ? t("Start offset", "ފެށޭ ތަން")
                        : t("End offset", "ނިމޭ ތަން")}{" "}
                      <input
                        type="number"
                        min={key === "start" ? 0 : 1}
                        max={draft.text.length}
                        value={item[key]}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            provisions: draft.provisions.map((row) =>
                              row.id === item.id
                                ? { ...row, [key]: Number(event.target.value) }
                                : row,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    {t("Parent provision", "މައި މާއްދާ")}{" "}
                    <select
                      value={item.parentId ?? ""}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          provisions: draft.provisions.map((row) =>
                            row.id === item.id
                              ? { ...row, parentId: event.target.value || null }
                              : row,
                          ),
                        })
                      }
                    >
                      <option value="">{t("None", "ނެތް")}</option>
                      {draft.provisions.slice(0, index).map((parent) => (
                        <option key={parent.id} value={parent.id}>
                          {parent.number}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        provisions: draft.provisions
                          .filter((row) => row.id !== item.id)
                          .map((row) =>
                            row.parentId === item.id
                              ? { ...row, parentId: item.parentId }
                              : row,
                          ),
                      })
                    }
                  >
                    {t("Remove provision", "މާއްދާ ނައްތާލާ")}
                  </button>
                </fieldset>
              ))}
              {error && (
                <p role="alert">
                  {error === "SELECT"
                    ? t(
                        "Select a passage in the editable text first.",
                        "ފުރަތަމަ ލިޔުމުން ބައެއް ހޮވާ.",
                      )
                    : error === "CONFLICT"
                      ? t(
                          "A newer revision exists. Copy your changes before reopening the entry.",
                          "އައު ނުސްޚާއެއް އެބައޮތް.",
                        )
                      : error === "INVALID"
                        ? t(
                            "Check the required text, metadata and provision boundaries.",
                            "ލިޔުމާއި މާއްދާގެ ސަރަހައްދު ބައްލަވާ.",
                          )
                        : t(
                            "Save failed. Your changes are still in the form.",
                            "ސޭވެއް ނުވި.",
                          )}
                </p>
              )}
              <button>
                {saving ? t("Saving…", "ސޭވް ކުރަނީ…") : t("Save", "ސޭވް ކުރޭ")}
              </button>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
