import React from "react";
import ReactDOM from "react-dom/client";
import "@ui/styles/workbench.css";
import "@ui/i18n";
import { App } from "@ui/App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
