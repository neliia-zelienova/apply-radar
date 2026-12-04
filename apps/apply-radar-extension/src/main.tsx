import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/global.css";
import App from "./App.tsx";

// Popup and side panel load the same page; the side panel adds ?view=panel
// (manifest.json) so it can fill the panel instead of the popup's fixed width.
if (new URLSearchParams(location.search).get("view") === "panel") {
  document.documentElement.dataset.view = "panel";
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
