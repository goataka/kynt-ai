// 画面に出す版。値は作る時に vite.config.ts の define で入る
declare const __APP_VERSION__: string;
declare const __APP_BUILT_AT__: string;
declare const __APP_COMMIT__: string;

export type BuildInfo = Readonly<{
  /** 版。例：0.1.0 */
  version: string;
  /** 作った日（日本の日付）。例：2026-12-14 */
  builtAt: string;
  /** 作ったコミットの短い目印。手元で作った時は「手元」 */
  commit: string;
}>;

export const buildInfo: BuildInfo = {
  version: __APP_VERSION__,
  builtAt: __APP_BUILT_AT__,
  commit: __APP_COMMIT__,
};

/** 画面のいちばん下に出す文。不具合の報告に、この文をそのまま書いてもらう */
export function versionLabel(info: BuildInfo): string {
  return `版 ${info.version}（${info.builtAt} 作成、${info.commit}）`;
}
