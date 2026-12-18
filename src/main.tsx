import React from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import App from "./App";
import { PreviewToggle } from "./ui/components/PreviewToggle";
import "./ui/styles.css";

// The Mobile preview loads a second copy of the app in an iframe; only the
// top-level page reports analytics so previews don't double-count visits.
const isPreviewFrame = window.self !== window.top;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PreviewToggle />
    <App />
    {!isPreviewFrame && <Analytics />}
  </React.StrictMode>
);
