import { CollectionName } from "./collection-store";

/**
 * 保存の形の版。形を変えた時は版を上げ、下の migrations に移行の処理を足す
 * 要件 K-08、受け入れ基準 AC-K05
 * - 1：最初の形
 * - 2：移行した月の合計（monthlyRecords）と月の締め（monthlyCloses）が、必ずある
 * - 3：シフトの割り当て（shiftAssignments）が、必ずある
 *
 * 後から足した集まりで、無ければ空とみなすものは、版を上げずに optionalCollections に足す
 * 保存のキーが変わらないので、前の版に戻しても今のデータを読める（切り戻しの時のデータ）。AIの判断（2026-12-22）
 */
export const schemaVersion = 3;

/** 無ければ空とみなす集まり。版3の後に足した */
export const optionalCollections: readonly CollectionName[] = [
  "healthInterviewRequests",
  "pcLogs",
  "healthMeasures",
  "onCallDuties",
  "absenceDecisions",
];

export type Collections = Readonly<Record<CollectionName, readonly unknown[]>>;
type LooseCollections = Readonly<Partial<Record<string, readonly unknown[]>>>;

/** 版 N の形を、版 N+1 の形にする。監査ログの中身は変えない */
const migrations: Readonly<
  Record<number, (collections: LooseCollections) => LooseCollections>
> = {
  1: (collections) => ({
    ...collections,
    monthlyRecords: collections.monthlyRecords ?? [],
    monthlyCloses: collections.monthlyCloses ?? [],
  }),
  2: (collections) => ({
    ...collections,
    shiftAssignments: collections.shiftAssignments ?? [],
  }),
};

export class UnsupportedVersionError extends Error {}

/** 前の版の形を、今の版の形にする。今より新しい版は読めない */
export function migrate(
  collections: LooseCollections,
  fromVersion: number,
): LooseCollections {
  if (
    !Number.isInteger(fromVersion) ||
    fromVersion < 1 ||
    fromVersion > schemaVersion
  ) {
    throw new UnsupportedVersionError(
      `版 ${fromVersion} の形は読めません。この kynt-ai は版 ${schemaVersion} までです。`,
    );
  }
  let current = collections;
  for (let version = fromVersion; version < schemaVersion; version += 1) {
    const step = migrations[version];
    if (!step)
      throw new UnsupportedVersionError(`版 ${version} の移行がありません。`);
    current = step(current);
  }
  if (optionalCollections.every((name) => current[name] !== undefined))
    return current;
  return Object.fromEntries([
    ...optionalCollections.map((name) => [name, current[name] ?? []]),
    ...Object.entries(current),
  ]) as LooseCollections;
}

/** すべての集まりが配列なら、今の版の形とみなす */
export function isComplete(
  collections: LooseCollections,
): collections is Collections {
  return Object.values(CollectionName).every((name) =>
    Array.isArray(collections[name]),
  );
}
