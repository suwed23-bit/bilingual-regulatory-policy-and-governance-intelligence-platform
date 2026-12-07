import { WorkspaceAccess } from "./workspaces.js";
import "@fontsource/noto-sans-thaana";
import "./styles.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { specimen } from "../../../fixtures/synthetic/specimen.js";
import {
  defaultPreferences,
  preferencesSchema,
} from "../../../packages/contracts/src/index.js";
import type { Preferences } from "../../../packages/contracts/src/index.js";

const storageKey = "policybridge.preferences";
const copy = {
  en: {
    settings: "Preferences",
    language: "Language",
    theme: "Appearance",
    system: "System",
    light: "Light",
    dark: "Dark",
    title: "Bilingual document specimen",
    safety: "Synthetic text for layout testing",
    reference: "Example source address",
  },
  dv: {
    settings: "ސެޓިންގްސް",
    language: "ބަސް",
    theme: "ފެންނަ ގޮތް",
    system: "ސިސްޓަމް",
    light: "އަލި",
    dark: "އަނދިރި",
    title: "ދެ ބަހުގެ ލިޔުމެއްގެ ނަމޫނާ",
    safety: "ޓެސްޓް ކުރުމަށް ހަދާފައިވާ ލިޔުން",
    reference: "މިސާލު ލިންކު",
  },
};

function readPreferences(): Preferences {
  try {
    const saved = preferencesSchema.safeParse(
      JSON.parse(localStorage.getItem(storageKey) ?? "null"),
    );
    return saved.success ? saved.data : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}

function App() {
  const [preferences, setPreferences] = useState(readPreferences);
  const labels = copy[preferences.locale];

  useEffect(() => {
    const root = document.documentElement;
    root.lang = preferences.locale;
    root.dir = preferences.locale === "dv" ? "rtl" : "ltr";
    root.dataset.theme = preferences.theme;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // Preferences remain available in memory if storage is denied.
    }
  }, [preferences]);

  function updatePreference(key: keyof Preferences, value: string) {
    const next = preferencesSchema.safeParse({ ...preferences, [key]: value });
    if (next.success) setPreferences(next.data);
  }

  return (
    <>
      <a className="skip" href="#content">
        {labels.title}
      </a>
      <header>
        <span lang="en" dir="ltr" className="wordmark">
          PolicyBridge
        </span>
      </header>
      <div className="shell">
        <aside aria-labelledby="preferences">
          <h2 id="preferences">{labels.settings}</h2>
          <label>
            {labels.language}
            <select
              value={preferences.locale}
              onChange={(event) =>
                updatePreference("locale", event.target.value)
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
            {labels.theme}
            <select
              value={preferences.theme}
              onChange={(event) =>
                updatePreference("theme", event.target.value)
              }
            >
              <option value="system">{labels.system}</option>
              <option value="light">{labels.light}</option>
              <option value="dark">{labels.dark}</option>
            </select>
          </label>
        </aside>
        <main id="content" tabIndex={-1}>
          <WorkspaceAccess locale={preferences.locale} />
          <h1>{labels.title}</h1>
          <p className="muted">{labels.safety}</p>
          <div className="specimen">
            <section lang="en" dir="ltr">
              <h2>English</h2>
              <p>{specimen.en}</p>
            </section>
            <section lang="dv" dir="rtl">
              <h2>ދިވެހި</h2>
              <p>
                <bdi dir="ltr">4.2</bdi>
                {specimen.dv.slice(3)}
              </p>
            </section>
          </div>
          <p className="muted">
            {labels.reference}
            <br />
            <bdi dir="ltr">{specimen.reference}</bdi>
          </p>
        </main>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
