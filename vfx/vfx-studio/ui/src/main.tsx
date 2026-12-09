import React from "react";
import ReactDOM from "react-dom/client";
import "@ui/styles/workbench.css";
import "@ui/i18n";
import { App } from "@ui/App";
// PixelPipeline: our words, files and lists, look
import "@ui/pp/look.css";
import "@ui/pp/files-acts";
import "@ui/pp/look-theme";
import { FilesLayer } from "@ui/pp/files-ask";
import { Windows } from "@ui/pp/files-windows";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <FilesLayer>
      <App />
      <Windows />
    </FilesLayer>
  </React.StrictMode>
);
