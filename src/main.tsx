import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { createBrowserStore } from "./ui/useAppState";
import "./ui/styles.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("root の要素が見つかりません");
}

createRoot(rootElement).render(
  <StrictMode>
    <App store={createBrowserStore()} />
  </StrictMode>,
);
