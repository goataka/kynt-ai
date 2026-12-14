import { Component, type ErrorInfo, type ReactNode } from "react";
import { rescueDump } from "../data/local-storage/rescue";
import { downloadText } from "./download";
import { buildInfo, versionLabel } from "./version";

const bugReport =
  "https://github.com/goataka/kynt-ai/discussions/new?category=%E4%B8%8D%E5%85%B7%E5%90%88%E3%81%AE%E5%A0%B1%E5%91%8A";

type Props = Readonly<{
  children: ReactNode;
  /** 書き出す元の保存先 */
  storage: Storage;
  now?: () => Date;
  /** 「もう一度開く」で呼ぶ。ふだんはページを読み直す */
  reload?: () => void;
}>;

type State = Readonly<{ error?: unknown }>;

/**
 * 思いがけない不具合で画面を出せない時に、真っ白にせず、次にできることを出す。要件 K-14、受け入れ基準 AC-K20
 * データの扱いの仕組みを通さずに保存先から直接書き出すので、不具合がその中にあっても、データをファイルに残せる
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // 開発者が調べられるよう、ブラウザの開発者向けの画面に残す
    console.error(error, info.componentStack);
  }

  private exportData = () => {
    const now = (this.props.now ?? (() => new Date()))();
    const dump = rescueDump(this.props.storage, now);
    downloadText(
      `kynt-ai-${dump.exportedAt}.json`,
      JSON.stringify(dump, null, 2),
      "application/json",
    );
  };

  private reload = () => {
    (this.props.reload ?? (() => window.location.reload()))();
  };

  render() {
    if (!("error" in this.state)) return this.props.children;
    const { error } = this.state;
    const message = error instanceof Error ? error.message : String(error);
    return (
      <main className="rescue">
        <h1>kynt-ai 勤怠管理</h1>
        <section role="alert" aria-labelledby="rescue-title">
          <h2 id="rescue-title">
            思いがけない不具合で、画面を出せませんでした
          </h2>
          <p>
            保存したデータは、このブラウザの中に残っています。次の順に試してください。
          </p>
          <ol>
            <li>
              <button type="button" onClick={this.reload}>
                もう一度開く
              </button>
            </li>
            <li>
              直らない時は、
              <button type="button" onClick={this.exportData}>
                保存したデータを書き出す
              </button>
              で、データをファイルに残してください。直った版で、データ管理の「JSONで読み込む」から戻せます。
            </li>
            <li>
              <a href={bugReport}>不具合の報告</a>
              に、していた操作と、下の版と誤りの文を書いてください。書き出したファイルには勤務の記録などが入っているため、報告には付けないでください。
            </li>
          </ol>
          <p className="hint">{versionLabel(buildInfo)}</p>
          <details>
            <summary>誤りの文</summary>
            <pre>{message}</pre>
          </details>
        </section>
      </main>
    );
  }
}
