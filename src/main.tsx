import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  appLocalStorage,
  appSessionStorage,
} from "./data/local-storage/browser-storage";
import { storageUsageRatio } from "./data/local-storage/storage-usage";
import { App } from "./ui/App";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { isFramed } from "./ui/frame-guard";
import { createStorageSession } from "./ui/session";
import { createBrowserStore } from "./ui/useAppState";
import "./ui/styles.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("root の要素が見つかりません");
}

/** 保存の形の移行が容量不足などで失敗した時は、前の版のデータを残したまま、理由を出して止める。受け入れ基準 AC-K03、AC-K05 */
function startApp() {
  // ほかのページの枠の中では、操作の画面を出さない。クリックジャッキングへの備え。AC-K68、D-046
  if (isFramed(window)) {
    return (
      <main>
        <h1>kynt-ai 勤怠管理</h1>
        <p role="alert">
          ほかのページの中に埋め込まれているため、開けません。勤怠の画面は、ブラウザのタブで直接開いてください。
        </p>
      </main>
    );
  }
  try {
    return (
      <App
        store={createBrowserStore()}
        session={createStorageSession(appSessionStorage(), appLocalStorage())}
        storageUsage={() => storageUsageRatio(appLocalStorage())}
      />
    );
  } catch (error) {
    return (
      <main>
        <h1>kynt-ai 勤怠管理</h1>
        <p role="alert">
          保存したデータを今の版の形に移せなかったため、開けませんでした。前の版のデータはそのまま残しています。
          {error instanceof Error ? error.message : String(error)}
        </p>
      </main>
    );
  }
}

// 表示の途中の思いがけない不具合で、画面を真っ白にしない。受け入れ基準 AC-K20
createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary storage={appLocalStorage()}>{startApp()}</ErrorBoundary>
  </StrictMode>,
);
