import type { EmployeeId } from "./employee";
import type { Punch } from "./punch";
import type { AttendanceRequest } from "./request";

function toPunch(request: AttendanceRequest): Punch | undefined {
  const corrected = request.correctedPunch;
  if (!corrected) return undefined;
  const { kind, location, punchedAt } = corrected;
  return {
    id: request.id,
    employeeId: request.applicantId,
    kind,
    location,
    punchedAt,
  };
}

function isApprovedCorrection(
  request: AttendanceRequest,
  employeeId: EmployeeId,
) {
  return (
    request.applicantId === employeeId &&
    request.kind === "punchCorrection" &&
    request.status === "approved"
  );
}

/**
 * 勤怠の計算に使う打刻。元の打刻は残したまま、承認された打刻修正を重ねる
 * 置き換え先のある修正は、その元の打刻の代わりに使う
 */
export function effectivePunches(
  employeeId: EmployeeId,
  punches: readonly Punch[],
  requests: readonly AttendanceRequest[],
): readonly Punch[] {
  const corrections = requests.filter((r) =>
    isApprovedCorrection(r, employeeId),
  );
  const replaced = new Set(
    corrections.map((r) => r.correctedPunch?.replacesPunchId),
  );
  const added = corrections.map(toPunch).filter((p) => p !== undefined);
  return [...punches.filter((p) => !replaced.has(p.id)), ...added].sort(
    (a, b) => a.punchedAt.localeCompare(b.punchedAt),
  );
}

/** 打刻の履歴の1行。元の打刻と打刻修正の申請を並べる */
export type PunchHistoryEntry = Readonly<{
  id: string;
  kind: Punch["kind"];
  punchedAt: string;
  /** 打刻なら undefined。打刻修正なら申請の状態 */
  requestStatus: AttendanceRequest["status"] | undefined;
  /** 勤怠の計算に使うか。承認された修正に置き換えられた打刻と、未承認の修正は使わない */
  used: boolean;
  /** 打刻に残した場所の名前（店舗、現場、訪問先）。AC-A08 */
  place?: string | undefined;
}>;

/**
 * 打刻の履歴。元の打刻は消さずに残し、打刻修正の申請とあわせて時刻の順に並べる
 * 法令と機能の対応表 L-31（労働時間の適正な把握のためのガイドライン、記録の改ざんを防ぐ）
 */
export function punchHistory(
  employeeId: EmployeeId,
  punches: readonly Punch[],
  requests: readonly AttendanceRequest[],
): readonly PunchHistoryEntry[] {
  const used = new Set(
    effectivePunches(employeeId, punches, requests).map((p) => p.id),
  );
  const original = punches.map((p) => ({
    id: p.id,
    kind: p.kind,
    punchedAt: p.punchedAt,
    requestStatus: undefined,
    used: used.has(p.id),
    place: p.place,
  }));
  const corrections = requests
    .filter((r) => r.applicantId === employeeId && r.kind === "punchCorrection")
    .flatMap((r) =>
      r.correctedPunch
        ? [
            {
              id: r.id,
              kind: r.correctedPunch.kind,
              punchedAt: r.correctedPunch.punchedAt,
              requestStatus: r.status,
              used: used.has(r.id),
            },
          ]
        : [],
    );
  return [...original, ...corrections].sort((a, b) =>
    a.punchedAt.localeCompare(b.punchedAt),
  );
}
