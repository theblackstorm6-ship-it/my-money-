import { initializePwaExperience } from "./lib/pwaExperience";
import { getLanguage, setLanguage } from "./lib/i18n";
import { applyTextSize } from "./lib/textSize";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles/index.css";
import "./styles/typography.css";
import "./styles/pwa.css";
import "./styles/simplicity.css";
import "./styles/redesign.css";
initializePwaExperience();
applyTextSize();
setLanguage(getLanguage());
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      /* No financial or auth data is logged. */
    });
  });
