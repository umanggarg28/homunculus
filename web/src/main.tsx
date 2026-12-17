import "@fontsource-variable/newsreader/standard.css";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/space-grotesk";
import "@fontsource/michroma";
import "@fontsource-variable/host-grotesk";
import "@fontsource-variable/martian-mono/standard.css";
import "@fontsource/doto/700.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// The design system, in the order its layers build on each other.
import "./design/tokens.css";
import "./design/base.css";
import "./design/layout.css";
import "./design/theme.css";
import "./design/markdown.css";
import "./design/console.css";
import "./design/memory.css";
import "./design/studio.css";
import "./design/atlas.css";
import "./design/vision.css";
import "./design/logbook.css";
import "./design/unified.css";
import "./design/visuals.css";
import "./design/workspace.css";

// A new build replaces the hashed chunk files, so a tab opened on an earlier
// build can fail to load a chunk. Vite reports that as `vite:preloadError`:
// reload once to pick up the current index.html and chunk names. The sessionStorage
// stamp stops a reload loop if the failure is something other than a deploy.
window.addEventListener("vite:preloadError", (event) => {
  const KEY = "chunk-reload-at";
  const last = Number(sessionStorage.getItem(KEY) || 0);
  if (Date.now() - last > 10_000) {
    sessionStorage.setItem(KEY, String(Date.now()));
    event.preventDefault(); // we handle it: don't also throw
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Swallow: PWA is progressive enhancement, not load-bearing.
    });
  });
}
