import { Link } from "react-router-dom";
import type { Workspace } from "../../../packages/contracts/src/index.js";
import { defaults, preferences, shortcut } from "./preferences.js";
import type { Settings } from "./preferences.js";
import { routes } from "./routes.js";

export function SettingsPage({
  current,
  change,
  workspace,
}: {
  current: Settings;
  workspace?: Workspace;
  change: (value: Settings) => void;
}) {
  const dv = current.locale === "dv";
  const t = (en: string, dh: string) => (dv ? dh : en);
  function update(key: keyof Settings, value: unknown) {
    const result = preferences.safeParse({ ...current, [key]: value });
    if (result.success) change(result.data);
  }
  function move(from: number, to: number) {
    const items = [...current.shortcuts];
    const [item] = items.splice(from, 1);
    if (item) items.splice(to, 0, item);
    update("shortcuts", items);
  }
  return (
    <div className="settings-page">
      <h1>{t("Settings", "ސެޓިންގްސް")}</h1>
      <details>
        <summary>{t("Advanced tools", "އިތުރު ތަކެތި")}</summary>
        <Link to="/corpus">{t("Corpus Studio", "ކޯޕަސް ސްޓޫޑިއޯ")}</Link>
      </details>
      <section>
        <h2>{t("Language and appearance", "ބަސް އަދި ފެންނަ ގޮތް")}</h2>
        <label>
          {t("Language", "ބަސް")}
          <select
            value={current.locale}
            onChange={(e) => update("locale", e.target.value)}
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
          {t("Appearance", "ފެންނަ ގޮތް")}
          <select
            value={current.theme}
            onChange={(e) => update("theme", e.target.value)}
          >
            <option value="system">{t("System", "ސިސްޓަމް")}</option>
            <option value="light">{t("Light", "އަލި")}</option>
            <option value="dark">{t("Dark", "އަނދިރި")}</option>
          </select>
        </label>
        <label>
          {t("Density", "ޖާގަ")}
          <select
            value={current.density}
            onChange={(e) => update("density", e.target.value)}
          >
            <option value="comfortable">{t("Comfortable", "އާންމު")}</option>
            <option value="compact">{t("Compact", "ކުޑަ")}</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={current.largeText}
            onChange={(e) => update("largeText", e.target.checked)}
          />
          {t("Larger text", "ބޮޑު އަކުރު")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={current.reduceMotion}
            onChange={(e) => update("reduceMotion", e.target.checked)}
          />
          {t("Reduce motion", "ހަރަކާތް ކުޑަކުރޭ")}
        </label>
      </section>
      <section>
        <h2>{t("Navigation", "ނެވިގޭޝަން")}</h2>
        <label>
          {t("Landing page", "ފުރަތަމަ ޞަފްޙާ")}
          <select
            value={current.landing}
            onChange={(e) => update("landing", e.target.value)}
          >
            {(["home", "library", "translator"] as const).map((id) => (
              <option key={id} value={routes[id][0]}>
                {routes[id][dv ? 2 : 1]}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={current.collapsed}
            onChange={(e) => update("collapsed", e.target.checked)}
          />
          {t("Collapse desktop sidebar", "ސައިޑްބާ ކުދިކުރޭ")}
        </label>
        <h3>{t("Mobile shortcuts", "މޮބައިލް ޝޯޓްކަޓް")}</h3>
        <ol>
          {current.shortcuts.map((id, index) => {
            const name = routes[id][dv ? 2 : 1];
            return (
              <li key={id}>
                {name}{" "}
                <button
                  aria-label={`${name} ${t("move up", "މައްޗަށް")}`}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  ↑
                </button>{" "}
                <button
                  aria-label={`${name} ${t("move down", "ތިރިއަށް")}`}
                  disabled={index === current.shortcuts.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  ↓
                </button>{" "}
                <button
                  disabled={current.shortcuts.length === 3}
                  aria-label={`${t("Remove", "ނައްތާލާ")} ${name}`}
                  onClick={() =>
                    update(
                      "shortcuts",
                      current.shortcuts.filter((item) => item !== id),
                    )
                  }
                >
                  ×
                </button>
              </li>
            );
          })}
        </ol>
        <label>
          {t("Add shortcut", "ޝޯޓްކަޓް އިތުރުކުރޭ")}
          <select
            value=""
            disabled={current.shortcuts.length === 5}
            onChange={(e) =>
              update("shortcuts", [...current.shortcuts, e.target.value])
            }
          >
            <option value="">—</option>
            {shortcut.options
              .filter((id) => !current.shortcuts.includes(id))
              .map((id) => (
                <option key={id} value={id}>
                  {routes[id][dv ? 2 : 1]}
                </option>
              ))}
          </select>
        </label>
      </section>
      <section>
        <h2>{t("Documents", "ލިޔުންތައް")}</h2>
        <p dir="auto">PDF / TXT · 5 MiB · 40 PDF / 5,000 TXT</p>
      </section>
      <section>
        <h2>{t("Workspace and security", "ވާކްސްޕޭސް އަދި ސަލާމަތް")}</h2>
        {workspace && (
          <p>
            <bdi>{workspace.name}</bdi> · <bdi lang="en">{workspace.role}</bdi>
          </p>
        )}
        <Link to="/account">
          {t("Account and membership", "އެކައުންޓާއި މެމްބަރުކަން")}
        </Link>
      </section>
      <section>
        <h2>{t("AI and translation", "އެއައި އަދި ތަރުޖަމާ")}</h2>
        <p>
          {t(
            "The local mT5 model is limited to synthetic evaluation.",
            "ލޯކަލް mT5 މޮޑެލް ލިބެނީ މިސާލު ޓެސްޓަށް.",
          )}
        </p>
        <Link to="/translator">
          {t("Check translation availability", "ތަރުޖަމާ ލިބޭތޯ ބައްލަވާ")}
        </Link>
      </section>
      <button className="workspace-action" onClick={() => change(defaults)}>
        {t("Reset preferences", "ސެޓިންގްސް ރީސެޓްކުރޭ")}
      </button>
    </div>
  );
}
