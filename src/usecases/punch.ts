import { absenceOn, describeAbsence } from "../domain/absence";
import {
  instantText,
  toBusinessDate,
  toBusinessTime,
} from "../domain/business-date";
import type { EmployeeId } from "../domain/employee";
import {
  PunchKind,
  placeMaxLength,
  punchKindLabels,
  type Punch,
  WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";
import { effectivePunchesOf } from "./attendance";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { assertNotRetired } from "./employment";
import { assertNotClosed, reopenChangedMonths } from "./monthly-close";

export type PunchInput = Readonly<{
  employeeId: EmployeeId;
  kind: PunchKind;
  location: WorkLocation;
  /** 場所の名前（店舗、現場、訪問先）。訪問の開始では必須。要件 A-11、AC-A08 */
  place?: string | undefined;
  /** 休憩の開始を中抜けにする。休憩の開始の時だけ付く。要件 A-12、AC-A12 */
  away?: boolean | undefined;
}>;

/** 場所の名前の誤り。訪問の開始に無い時と、長すぎる時。AC-A08 */
export class PlaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceError";
  }
}

function placeOf(input: PunchInput) {
  const place = input.place?.trim() || undefined;
  if (input.kind === PunchKind.visitStart && place === undefined) {
    throw new PlaceError(
      "訪問の開始には、訪問先の名前を入れてください。利用者の名前ではなく、番号や地名にします。",
    );
  }
  if (place !== undefined && place.length > placeMaxLength) {
    throw new PlaceError(
      `場所の名前は${placeMaxLength}文字までにしてください。`,
    );
  }
  return place;
}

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
 * 育児休業や休職などの期間の日は打刻できない。期間を早く終えて働く時は、人事・労務が期間を直す。AC-E25
 */
function assertNotAbsent(
  dependencies: Dependencies,
  employeeId: string,
  today: string,
) {
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === employeeId);
  const absence = absenceOn(employee?.absencePeriods, today);
  if (absence !== undefined) {
    throw new Error(
      `今日は${describeAbsence(absence)}の期間なので、打刻できません。休業や休職を早く終えて働く時は、人事・労務に期間の終わりの日を直してもらってください。`,
    );
  }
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
  assertNotAbsent(dependencies, input.employeeId, today);
  if (!allowedNextKinds(history, today).includes(input.kind)) {
    throw new PunchNotAllowedError(input.kind);
  }
  const place = placeOf(input);
  const punch: Punch = {
    employeeId: input.employeeId,
    kind: input.kind,
    location: input.location,
    ...(place === undefined ? {} : { place }),
    ...(input.away === true && input.kind === PunchKind.breakStart
      ? { away: true as const }
      : {}),
    id: dependencies.createId(),
    punchedAt: now.toISOString(),
  };
  const described = `${punchKindLabels[input.kind]}${punch.away === true ? "（中抜け）" : ""} ${workLocationLabels[input.location]}${place === undefined ? "" : ` ${place}`}`;
  dependencies.repositories.punches.append(punch);
  reopenChangedMonths(dependencies, input.employeeId, input.employeeId, [
    today,
  ]);
  recordAudit(dependencies, {
    actorId: input.employeeId,
    action: "punch",
    targetId: punch.id,
    detail: described,
    // 時刻は業務日付と時刻で出し、打刻の画面のボタンで入れたことを残す（D-060）
    after: `${described} ${instantText(punch.punchedAt)}（打刻のボタン）`,
  });
  return punch;
}

/**
 * 打刻の画面の、働く場所の初めの値。その人の最後の打刻の場所にする。在宅が多い人が、ログインのたびに選び直さずに済むように（PURE P-2、AC-K76）
 * 直行直帰はその日だけの場所なので、次の初めの値にはせず出社にする。打刻の無い人も出社
 */
export function initialPunchLocationOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
): WorkLocation {
  const last = dependencies.repositories.punches
    .listByEmployee(employeeId)
    .toSorted((a, b) => a.punchedAt.localeCompare(b.punchedAt))
    .at(-1);
  return last?.location === WorkLocation.remote
    ? WorkLocation.remote
    : WorkLocation.office;
}
