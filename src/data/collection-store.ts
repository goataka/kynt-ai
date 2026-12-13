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
} as const;

export type CollectionName =
  (typeof CollectionName)[keyof typeof CollectionName];

/** データの集まりを丸ごと読み書きする。保存先ごとに実装する */
export type CollectionStore = Readonly<{
  read: <T>(name: CollectionName) => readonly T[];
  write: <T>(name: CollectionName, items: readonly T[]) => void;
}>;
