export const CollectionName = {
  employees: "employees",
  punches: "punches",
  auditLogs: "auditLogs",
  requests: "requests",
  workStyles: "workStyles",
  settings: "settings",
  credentials: "credentials",
  monthlyRecords: "monthlyRecords",
  monthlyCloses: "monthlyCloses",
  shiftAssignments: "shiftAssignments",
  healthInterviewRequests: "healthInterviewRequests",
  pcLogs: "pcLogs",
  healthMeasures: "healthMeasures",
  onCallDuties: "onCallDuties",
  absenceDecisions: "absenceDecisions",
} as const;

export type CollectionName =
  (typeof CollectionName)[keyof typeof CollectionName];

/**
 * transaction の中で投げても、それまでの書き込みを戻さない失敗
 * 失敗した試みそのものを監査ログに残す時に使う（ログインの失敗。受け入れ基準 AC-J04）
 */
export class RecordedFailure extends Error {}

/**
 * 保存の容量がいっぱいの時に、データが失われていないことと、次にすることを伝える文
 * 古いデータだけを選んで消す操作は画面に無いので、手順は運用の手引きの「容量が満ちた時」に任せる
 */
export function storageFullNextStep() {
  return "それまでのデータは消えていません。システム管理者が「データ管理」の「JSONで書き出す」でバックアップを書き出してから、運用の手引きの「容量が満ちた時」の手順で古いデータを消してください。";
}

/**
 * 保存の容量がいっぱいで、書けなかった時の知らせ。要件 K-09、受け入れ基準 AC-K03
 * 何が起きたか、データは失われていないか、次に何をするかを、利用者の言葉で出す
 */
export const storageFullMessage = `ブラウザの保存の容量がいっぱいのため、この操作を保存できませんでした。この操作の変更は元に戻しました。${storageFullNextStep()}`;

/** 保存の容量がいっぱいで書けなかった。保存先によらず、この形で知らせる */
export class StorageFullError extends Error {
  constructor() {
    super(storageFullMessage);
    this.name = "StorageFullError";
  }
}

/** データの集まりを丸ごと読み書きする。保存先ごとに実装する */
export type CollectionStore = Readonly<{
  read: <T>(name: CollectionName) => readonly T[];
  write: <T>(name: CollectionName, items: readonly T[]) => void;
  /**
   * work の中の書き込みを1つにまとめる。どれかが失敗したら、まとめた書き込みをすべて書く前に戻す
   * RecordedFailure の時だけは戻さない
   * 記録と監査ログの片方だけが残らないようにする。要件 I-01、K-09、受け入れ基準 AC-K03
   * work が Promise を返す時は、それが終わるまでをまとめる
   */
  transaction: <T>(work: () => T) => T;
}>;
