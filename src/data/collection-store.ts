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
} as const;

export type CollectionName =
  (typeof CollectionName)[keyof typeof CollectionName];

/**
 * transaction の中で投げても、それまでの書き込みを戻さない失敗
 * 失敗した試みそのものを監査ログに残す時に使う（ログインの失敗。受け入れ基準 AC-J04）
 */
export class RecordedFailure extends Error {}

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
