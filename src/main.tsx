import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initAppearance } from "./lib/appearance";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

// theme-boot.js has already themed the page; this keeps it following the settings and Windows.
initAppearance();

// In the dev server opened in an ordinary browser there is no Tauri backend: answer with a
// fake one so the interface can be looked at. `import.meta.env.DEV` is false in production
// builds, so the import below is removed from them entirely.
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
  const { installMockBackend } = await import("./dev/mockBackend");
  installMockBackend();
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
