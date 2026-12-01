import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initAppearance } from "./lib/appearance";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

// theme-boot.js has already themed the page; this keeps it following the settings and Windows.
initAppearance();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
