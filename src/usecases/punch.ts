import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { EmployeeId } from "../domain/employee";
import {
  punchKindLabels,
  type Punch,
  type PunchKind,
  type WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";
import { effectivePunchesOf } from "./attendance";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { assertNotRetired } from "./employment";
import { assertNotClosed } from "./monthly-close";

export type PunchInput = Readonly<{
  employeeId: EmployeeId;
  kind: PunchKind;
  location: WorkLocation;
}>;

export class PunchNotAllowedError extends Error {
  constructor(kind: PunchKind) {
    super(`今は「${punchKindLabels[kind]}」の打刻はできません。`);
    this.name = "PunchNotAllowedError";
  }
}

export class ClockWentBackError extends Error {
  /** 利用者の時計を疑う言い方はしない。記録の側に先の時刻があることもあるため、最後の打刻の日時を示す。不具合 D-008 */
  constructor(latestPunchedAt: string) {
    super(
      `前の打刻より早い時刻では打刻できません。最後の打刻は ${toBusinessDate(latestPunchedAt)} ${toBusinessTime(latestPunchedAt)} です。`,
    );
    this.name = "ClockWentBackError";
  }
}

/** 実際に打刻した記録に、今より後の時刻のものがあれば、打刻できない。受け入れ基準 AC-K04 */
function assertNotBefore(recorded: readonly Punch[], now: Date) {
  const later = recorded
    .map((p) => p.punchedAt)
    .filter((punchedAt) => new Date(punchedAt) > now)
    .sort();
  const latest = later.at(-1);
  if (latest !== undefined) throw new ClockWentBackError(latest);
}

/**
 * 打刻する。時計の戻りは、実際に打刻した記録で確かめる
 * 次に押せる打刻は、承認された打刻修正を重ねた打刻のうち、今までのもので決める
 * 先の時刻に直す打刻修正は申請も承認もできないが、前の版で承認されたものが残っていても、今日の打刻を止めない。受け入れ基準 AC-D16
 */
export function recordPunch(dependencies: Dependencies, input: PunchInput) {
  assertNotRetired(dependencies, input.employeeId, "打刻");
  const now = dependencies.now();
  assertNotBefore(
    dependencies.repositories.punches.listByEmployee(input.employeeId),
    now,
  );
  const history = effectivePunchesOf(dependencies, input.employeeId).filter(
    (p) => new Date(p.punchedAt) <= now,
  );
  const today = toBusinessDate(now);
  assertNotClosed(dependencies, input.employeeId, today);
  if (!allowedNextKinds(history, today).includes(input.kind)) {
    throw new PunchNotAllowedError(input.kind);
  }
  const punch: Punch = {
    ...input,
    id: dependencies.createId(),
    punchedAt: now.toISOString(),
  };
  dependencies.repositories.punches.append(punch);
  recordAudit(dependencies, {
    actorId: input.employeeId,
    action: "punch",
    targetId: punch.id,
    detail: `${punchKindLabels[input.kind]} ${workLocationLabels[input.location]}`,
    after: `${punchKindLabels[input.kind]} ${workLocationLabels[input.location]} ${punch.punchedAt}`,
  });
  return punch;
}
