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
