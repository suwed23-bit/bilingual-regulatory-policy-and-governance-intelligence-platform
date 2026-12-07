import "@fontsource/noto-sans-thaana";
import "./styles.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { readPreferences, storageKey } from "./preferences.js";
import { Shell } from "./shell.js";

const initialPreferences = readPreferences();
if (window.location.pathname === "/" && initialPreferences.landing !== "/")
  window.history.replaceState(null, "", initialPreferences.landing);

function App() {
  const [preferences, setPreferences] = useState(initialPreferences);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = preferences.locale;
    root.dir = preferences.locale === "dv" ? "rtl" : "ltr";
    root.dataset.theme = preferences.theme;
    root.dataset.density = preferences.density;
    root.dataset.largeText = String(preferences.largeText);
    root.dataset.reduceMotion = String(preferences.reduceMotion);
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // Preferences remain available for this session.
    }
  }, [preferences]);
  return (
    <BrowserRouter>
      <Shell settings={preferences} update={setPreferences} />
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
