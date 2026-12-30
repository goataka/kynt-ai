import type { PayrollLayoutColumn } from "../domain/company-settings";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf } from "../domain/closing";
import {
  employeeOn,
  isEmployedDuring,
  type Employee,
} from "../domain/employee";
import {
  annualLeaveTypeId,
  isTakenBy,
  leaveDaysOf,
  LeaveUnit,
} from "../domain/leave";
import { storageFullNextStep } from "../data/collection-store";
import { actorOf } from "./actor";
import { recordAuditIfRoom } from "./audit";
import { CloseStage } from "../domain/monthly-close";
import { WorkStyleKind, workStyleKindLabels } from "../domain/work-style";
import { toCsv } from "./csv";
import type { Dependencies } from "./dependencies";
import { closeStageOf } from "./monthly-close";
import { monthlyTardinessOf } from "./tardiness";
import { noTardinessTotals } from "../domain/tardiness";
import { monthlyTimesheetOf } from "./timesheet";

export class PayrollRuleError extends Error {}

/** 書き出しの選び方。未確定のまま書き出すことを確かめたか（AC-G08）と、時間の形（AC-G11） */
export type PayrollExportOptions = Readonly<{
  unconfirmedAccepted: boolean;
  timeFormat?: PayrollTimeFormat;
}>;

/** 給与向けのCSVの1行。時間は分の整数。受け入れ基準 AC-G04 */
export type PayrollRow = Readonly<{
  employeeId: string;
  name: string;
  month: string;
  workDays: number;
  actualMinutes: number;
  scheduledExcessMinutes: number;
  legalOvertimeMinutes: number;
  overSixtyHoursMinutes: number;
  nightMinutes: number;
  legalHolidayMinutes: number;
  scheduledHolidayMinutes: number;
  annualLeaveDays: number;
  /** 年次有給休暇を時間単位で取った時間数。有休取得日数には入れない。要件 E-06、AC-E41 */
  annualLeaveHours: number;
  /**
   * 労働時間。裁量労働の人の出勤日はみなし時間で数え、ほかの人は実労働と同じ
   * 賃金台帳の労働時間数（労働基準法施行規則第54条第1項第5号）の元。法令と機能の対応表 L-20、AC-G04
   */
  workingMinutes: number;
  /** 所属。給与ソフトで部門ごとに分けるため。要件 G-08、AC-G13 */
  department: string;
  /** その月の勤務形態の名前。パートや契約などの雇用区分を勤務形態の名前で分けている会社は、この列で分けられる */
  workStyleName: string;
  /** その月の勤務形態の種類（固定時間、シフト、フレックスなど） */
  workStyleKind: string;
  /** 遅刻、早退、欠勤。給与の控除の元にする。要件 A-10、受け入れ基準 AC-A07 */
  lateCount: number;
  lateMinutes: number;
  earlyCount: number;
  earlyMinutes: number;
  absentDays: number;
  /** 記録なしの日の数。欠勤と決めていない、打刻も休暇も無い過ぎた出勤日。新-77、受け入れ基準 AC-A18 */
  noRecordDays: number;
  /** オンコールの待機の日数。手当の元。要件 B-11、受け入れ基準 AC-B38 */
  onCallDays: number;
}>;

/** CSVの列。見出しと値の取り出し方 */
export const payrollColumns: readonly (readonly [string, keyof PayrollRow])[] =
  [
    ["従業員番号", "employeeId"],
    ["氏名", "name"],
    ["対象月", "month"],
    ["出勤日数", "workDays"],
    ["実労働", "actualMinutes"],
    ["所定外", "scheduledExcessMinutes"],
    ["法定外", "legalOvertimeMinutes"],
    ["うち60時間超", "overSixtyHoursMinutes"],
    ["深夜", "nightMinutes"],
    ["法定休日", "legalHolidayMinutes"],
    ["所定休日", "scheduledHolidayMinutes"],
    ["有休取得日数", "annualLeaveDays"],
    // 給与ソフトの取り込みを変えないよう、足す列は最後に置く
    ["労働時間", "workingMinutes"],
    ["所属", "department"],
    ["勤務形態", "workStyleName"],
    ["勤務形態の種類", "workStyleKind"],
    ["遅刻回数", "lateCount"],
    ["遅刻の時間", "lateMinutes"],
    ["早退回数", "earlyCount"],
    ["早退の時間", "earlyMinutes"],
    ["欠勤日数", "absentDays"],
    ["オンコールの待機日数", "onCallDays"],
    ["有休の時間単位の時間数", "annualLeaveHours"],
    ["記録なし日数", "noRecordDays"],
  ];

/**
 * 給与向けのCSVの列の意味。似た名前の列を取り違えず、給与ソフトの項目に合わせられるようにする
 * 利用者：人事・労務。出どころ：外部の利用者 Muse のフィードバック（2026-12-16、締めとCSVの列）
 */
export const payrollColumnNotes: Readonly<Record<keyof PayrollRow, string>> = {
  employeeId: "給与ソフトの従業員番号と同じにして、人を合わせる",
  name: "確かめ用。人を合わせるのは従業員番号",
  month: "締めの期間の月（YYYY-MM）",
  workDays: "働いた時間がある日の数。休日に働いた日も入る",
  actualMinutes: "休憩を除いて実際に働いた時間",
  scheduledExcessMinutes:
    "所定の時間を超えたが、1日8時間と週40時間には収まる時間（法定内の残業）。法定外とは重ならない",
  legalOvertimeMinutes:
    "1日8時間か週40時間を超えた時間（時間外労働）。割増賃金の対象。法定休日の時間は入れない",
  overSixtyHoursMinutes:
    "法定外のうち、月60時間を超えた分。法定外の内訳なので、法定外に足さない",
  nightMinutes:
    "22時から翌5時に働いた時間。ほかの列と重なり、深夜の割増はほかの割増に足す",
  legalHolidayMinutes: "法定休日に働いた時間（休日労働）。法定外とは重ならない",
  scheduledHolidayMinutes:
    "法定休日でない会社の休日に働いた時間。週40時間を超えた分は法定外にも入る",
  annualLeaveDays:
    "年次有給休暇を取った日数。半日は0.5日。時間単位で取った分は入れない",
  annualLeaveHours:
    "年次有給休暇を時間単位で取った時間数。有休取得日数には入れない。時間単位の年休の労使協定が無い会社では0",
  workingMinutes:
    "賃金台帳の労働時間数の元。裁量労働の人の出勤日はみなし時間で数え、ほかの人は実労働と同じ",
  department: "従業員の画面の所属。部門ごとに分けて取り込む時に使う",
  workStyleName:
    "その月の締めの期間の初日の勤務形態の名前。パートや契約などを勤務形態の名前で分けていれば、雇用区分として使える",
  workStyleKind:
    "その月の勤務形態の種類（固定時間、シフト、フレックス、裁量労働など）",
  lateCount:
    "始業の時刻より後に出勤した日の数。フレックスの人は清算期間の総労働時間で精算するので、遅刻、早退、欠勤の5列はどれも0",
  lateMinutes:
    "遅刻した時間の合計。控除の元なので、時間の小数は切り捨てる（働かなかった時間より多く控除しない）",
  earlyCount: "終業の時刻より前に退勤した日の数",
  earlyMinutes:
    "早退した時間の合計。控除の元なので、時間の小数は切り捨てる（働かなかった時間より多く控除しない）",
  absentDays:
    "本人か上長、人事・労務が勤務表で欠勤と決めた日の数。控除の元。記録なしの日は入れない。この数え方ができる前に確定した月は、前の数え方（記録なしの日も入れる）のまま",
  noRecordDays:
    "過ぎた出勤日に、打刻も休暇も無く、まだ欠勤と決めていない日（勤務表の記録なし）の数。打刻を忘れて働いた日もあるので控除に使わず、締める前に打刻修正か欠勤と決めるかで直す",
  onCallDays:
    "シフトの画面で印を付けたオンコールの待機の日の数。待機の手当の元。呼び出されて働いた時間はほかの列に入る",
};

/**
 * 給与向けのCSVの時間の形。給与ソフトによって、取り込める時間の形が違うため、書き出す時に選べるようにする。AC-G11
 * 利用者：人事・労務。出どころ：外部の利用者 Muse のフィードバック（2026-12-16）と、給与ソフトの取り込みの調べ
 */
export const PayrollTimeFormat = {
  minutes: "minutes",
  decimalHours: "decimalHours",
  hoursMinutes: "hoursMinutes",
} as const;
export type PayrollTimeFormat =
  (typeof PayrollTimeFormat)[keyof typeof PayrollTimeFormat];

/** 時間の形の名前と、7時間30分の時の例 */
export const payrollTimeFormatLabels: Readonly<
  Record<PayrollTimeFormat, string>
> = {
  minutes: "分の整数（例：450）",
  decimalHours: "時間の小数（例：7.50）",
  hoursMinutes: "時:分（例：7:30）",
};

/** 分の整数でない形の時に、ファイル名に付ける目印。取り込みの設定と違う形のファイルを取り違えないようにする */
const timeFormatFileSuffix: Readonly<Record<PayrollTimeFormat, string>> = {
  minutes: "",
  decimalHours: "-時間の小数",
  hoursMinutes: "-時分",
};

const isTimeColumn = (key: keyof PayrollRow) => key.endsWith("Minutes");

/** 控除の元になる時間の列。時間の小数は切り捨てる */
const deductionColumns: readonly (keyof PayrollRow)[] = [
  "lateMinutes",
  "earlyMinutes",
];

/**
 * 分の時間を、選んだ形の文字にする
 * 時間の小数は小数第2位までにし、端数は切り上げる。働いた時間より少なく出さず、賃金の不払いにつながらないようにするため
 * 正確な値が要る時は、分の整数か時:分を選ぶ
 */
export function formatPayrollMinutes(
  minutes: number,
  format: PayrollTimeFormat,
  roundDown = false,
): string | number {
  if (format === PayrollTimeFormat.decimalHours) {
    // 1分は100分の5/3時間。整数で計算して、小数の誤差を出さない
    // 遅刻と早退は控除の元なので切り捨て、働かなかった時間より多く控除しない。AC-A07
    const hundredths = (roundDown ? Math.floor : Math.ceil)((minutes * 5) / 3);
    return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
  }
  if (format === PayrollTimeFormat.hoursMinutes) {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  }
  return minutes;
}

/** CSVと画面の表の、1つの欄の値。時間の列だけ、選んだ形にする */
export function payrollValueOf(
  row: PayrollRow,
  key: keyof PayrollRow,
  format: PayrollTimeFormat = PayrollTimeFormat.minutes,
): string | number {
  const value = row[key];
  return isTimeColumn(key) && typeof value === "number"
    ? formatPayrollMinutes(value, format, deductionColumns.includes(key))
    : value;
}

/** 画面の表に初めに出す列。給与へ渡す前に見比べる数だけにし、ほかは「すべての列」で見る（AC-G32） */
export const mainPayrollColumns: readonly (keyof PayrollRow)[] = [
  "employeeId",
  "name",
  "workDays",
  "actualMinutes",
  "legalOvertimeMinutes",
  "overSixtyHoursMinutes",
  "nightMinutes",
  "legalHolidayMinutes",
  "scheduledHolidayMinutes",
  "annualLeaveDays",
  "absentDays",
  "noRecordDays",
];

/**
 * 画面の表の、1つの列の合計。給与へ渡す前に、給与ソフトの合計と突き合わせる（AC-G32）
 * CSV の同じ列を足した数と必ず同じにする。時間の小数は、1人ずつ端数を丸めた後の値を足す。数でない列は undefined
 */
export function payrollTotalOf(
  rows: readonly PayrollRow[],
  key: keyof PayrollRow,
  format: PayrollTimeFormat = PayrollTimeFormat.minutes,
): string | number | undefined {
  const values = rows.map((row) => row[key]);
  if (key === "month" || values.some((value) => typeof value !== "number"))
    return undefined;
  // 0.5日や、時間の小数の誤差を出さないよう、100倍の整数で足す
  const sum = (numbers: readonly (string | number)[]) =>
    numbers.reduce<number>(
      (n, value) => n + Math.round(Number(value) * 100),
      0,
    );
  if (isTimeColumn(key) && format === PayrollTimeFormat.decimalHours)
    return (
      sum(rows.map((row) => payrollValueOf(row, key, format))) / 100
    ).toFixed(2);
  const total = sum(values as readonly number[]) / 100;
  return isTimeColumn(key) ? formatPayrollMinutes(total, format) : total;
}

/** 給与向けの集計を見られる人。人事・労務、給与の担当、システム管理者。要件 G-03、K-32 */
export const canExportPayroll = (user: Employee) =>
  user.roles.includes("hr") ||
  user.roles.includes("admin") ||
  user.roles.includes("payroll");

/** 月の締めと解除、締め日や書き出しの決まりを変えられる人。給与の担当は除く（職務を分ける）。要件 G-01、K-32 */
export const canManageClosing = (user: Employee) =>
  user.roles.includes("hr") || user.roles.includes("admin");

/**
 * その月の分の、給与向けの集計。法令と機能の対応表 L-20（賃金台帳の元）
 * その月の分の期間に1日でも在籍した人だけを出す。入社の前と退職の後の月は出さない
 */
export function payrollRowsOf(
  dependencies: Dependencies,
  given: Employee,
  month: string,
): PayrollRow[] {
  const actor = actorOf(dependencies, given.id, "給与向けの集計を出すことが");
  if (!canExportPayroll(actor)) {
    throw new PayrollRuleError(
      "給与向けの集計を出せるのは、人事・労務、給与の担当、システム管理者です。",
    );
  }
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  return dependencies.repositories.employees
    .list()
    .filter((employee) => isEmployedDuring(employee, period))
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map((employee) => {
      // 締めた月は、締めた時に残した値で出す。氏名は今の氏名（新-72、AC-G23）
      const snapshot = closedPayrollOf(dependencies, employee.id, month);
      return snapshot === undefined
        ? payrollRowOf(dependencies, employee, month)
        : { ...snapshot, name: employee.name };
    });
}

/** 締めた月に残した給与向けの集計。締めていない月と、残す前の版で締めた月は undefined */
export function closedPayrollOf(
  dependencies: Dependencies,
  employeeId: string,
  month: string,
): PayrollRow | undefined {
  const close = dependencies.repositories.monthlyCloses.find(employeeId, month);
  if (close?.stage !== CloseStage.closed || close.payroll === undefined)
    return undefined;
  // 記録なし日数の列ができる前に残した値には、その列が無い。その時の欠勤日数は記録なしの日も数えていたので、0 にする
  return {
    noRecordDays: 0,
    ...close.payroll,
    employeeId,
    month,
  } as unknown as PayrollRow;
}

/** 締めた時の値と今の計算が違う列の名前。締めた後の版で計算を直した時に、勤務表で知らせる（新-72、AC-G23） */
export function closedPayrollChangesOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): string[] {
  const snapshot = closedPayrollOf(dependencies, employee.id, month);
  if (snapshot === undefined) return [];
  const now = payrollRowOf(dependencies, employee, month);
  return payrollColumns
    .filter(([, key]) => key !== "name" && snapshot[key] !== now[key])
    .map(([label]) => label);
}

/** 締めた時に残す、1人の月の給与向けの集計（氏名、番号、月を除く）。締めの時に monthly-close から呼ぶ */
export function payrollSnapshotOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): Readonly<Record<string, string | number>> {
  const identity = new Set(["employeeId", "name", "month"]);
  return Object.fromEntries(
    Object.entries(payrollRowOf(dependencies, employee, month)).filter(
      ([key]) => !identity.has(key),
    ),
  );
}

/** 1人の月の給与向けの集計を、打刻から計算する */
function payrollRowOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): PayrollRow {
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  const today = toBusinessDate(dependencies.now());
  const timesheet = monthlyTimesheetOf(dependencies, employee, month);
  const { result, leaves, style } = timesheet;
  const { totals } = monthlyTardinessOf(
    dependencies,
    employee,
    month,
    timesheet,
  );
  // フレックスの人は清算期間の総労働時間で精算し、1日の標準に達しない時間も欠勤にならないので、
  // 控除の元の列に入れない（勤務表のコアタイムの印は出す）。AC-A07、L-61
  const deduction =
    style.kind === WorkStyleKind.flex ? noTardinessTotals : totals;
  return {
    employeeId: employee.id,
    name: employee.name,
    month,
    workDays: result.workDays,
    actualMinutes: result.actualMinutes,
    scheduledExcessMinutes: result.scheduledExcessMinutes,
    legalOvertimeMinutes: result.legalOvertimeMinutes,
    overSixtyHoursMinutes: result.overSixtyHoursMinutes,
    nightMinutes: result.nightMinutes,
    legalHolidayMinutes: result.legalHolidayMinutes,
    scheduledHolidayMinutes: result.scheduledHolidayMinutes,
    // 先の日付の予定は、取るまで有休取得日数に入れない。D-024
    annualLeaveDays: leaves
      .filter(
        (leave) =>
          leave.typeId === annualLeaveTypeId && isTakenBy(leave, today),
      )
      .reduce((sum, leave) => sum + leaveDaysOf(leave.unit), 0),
    annualLeaveHours: leaves
      .filter(
        (leave) =>
          leave.typeId === annualLeaveTypeId &&
          leave.unit === LeaveUnit.hours &&
          isTakenBy(leave, today),
      )
      .reduce((sum, leave) => sum + (leave.hours ?? 0), 0),
    workingMinutes: result.workingMinutes,
    // 所属は、その月の分の最後の日の所属。異動の適用日を過ぎた月から新しい所属になる（要件 H-06）
    department: employeeOn(employee, period.last).department,
    workStyleName: style.name,
    workStyleKind: workStyleKindLabels[style.kind],
    ...deduction,
    // 記録なしは控除の元ではなく、締める前に直す日の数なので、フレックスの人も出す
    noRecordDays: totals.noRecordDays,
    onCallDays: dependencies.repositories.onCallDuties
      .listByEmployee(employee.id)
      .filter(
        ({ date }) =>
          timesheet.period.first <= date && date <= timesheet.period.last,
      ).length,
  };
}

/**
 * その月の分の、給与向けの集計の確かさ
 * - beforeStart：期間の全部が、このシステムを使い始めた日より前。打刻が無く、集計は0になる。AC-G09
 * - partlyBeforeStart：期間の一部が、使い始めた日より前。その日より前の分は集計に入らない
 * - openEmployeeIds：締めていない人。その人の数は、締めるまでに変わることがある（未確定）。AC-G08
 */
export function payrollMonthStateOf(
  dependencies: Dependencies,
  month: string,
  rows: readonly PayrollRow[],
) {
  const { closingDay, startedOn } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  return {
    period,
    startedOn,
    beforeStart: startedOn !== undefined && period.last < startedOn,
    partlyBeforeStart:
      startedOn !== undefined &&
      period.first < startedOn &&
      startedOn <= period.last,
    openEmployeeIds: rows
      .filter(
        (row) =>
          closeStageOf(dependencies, row.employeeId, month) !==
          CloseStage.closed,
      )
      .map((row) => row.employeeId),
  };
}

/**
 * 給与向けのCSVのファイル名と中身
 * 使い始める前の月は、打刻が無く0になるため出さない。AC-G09
 * 締めていない人がいる月は、未確定であることを利用者が確かめた時（unconfirmedAccepted）だけ出し、ファイル名に「未確定」を付ける。AC-G08
 * 締める前の月も、警告を出したうえで出せるようにする。製品企画の答え（2026-12-14）
 */
export function payrollCsvFileOf(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
  options: PayrollExportOptions = {
    unconfirmedAccepted: false,
  },
) {
  const timeFormat = options.timeFormat ?? PayrollTimeFormat.minutes;
  const rows = payrollRowsOf(dependencies, actor, month);
  const state = payrollMonthStateOf(dependencies, month, rows);
  if (state.beforeStart) {
    throw new PayrollRuleError(
      `${month}分は、このシステムを使い始めた日（${state.startedOn}）より前の月です。打刻の記録が無いため、給与向けのCSVは出せません。前の仕組みの集計を使ってください。`,
    );
  }
  const isUnconfirmed = state.openEmployeeIds.length > 0;
  // 会社が全員を締めた月だけと決めた時は、確かめても未確定のままは出さない。AC-G14
  if (
    isUnconfirmed &&
    dependencies.repositories.settings.get().closedPayrollExportOnly
  ) {
    throw new PayrollRuleError(
      `${month}分は、締めていない人が${state.openEmployeeIds.length}人います。この会社は、全員を締めた月だけ給与向けのCSVを書き出す決まりです。全員を締めてから書き出してください。`,
    );
  }
  if (isUnconfirmed && !options.unconfirmedAccepted) {
    throw new PayrollRuleError(
      `${month}分は、締めていない人が${state.openEmployeeIds.length}人いて、数が未確定です。未確定のまま書き出すことを確かめてから書き出してください。`,
    );
  }
  const unconfirmed = isUnconfirmed ? "-未確定" : "";
  return {
    fileName: `kynt-ai-payroll-${month}${unconfirmed}${timeFormatFileSuffix[timeFormat]}.csv`,
    content: toPayrollCsv(
      rows,
      timeFormat,
      dependencies.repositories.settings.get().payrollLayout,
    ),
    openEmployeeIds: state.openEmployeeIds,
  };
}

/** 保存の容量がいっぱいで、未確定のまま書き出したことの記録を残せなかった時の知らせ。書き出しはできている。AC-K14 */
export const unconfirmedExportUnrecordedMessage = `保存の容量がいっぱいのため、給与向けのCSVを未確定のまま書き出したことの記録を残せませんでした。書き出しはできています。${storageFullNextStep()}`;

/**
 * 給与向けのCSVを書き出す時の、ファイル名と中身
 * 未確定のまま書き出した時は、誰が、どの月を、締めていない人が何人いる状態で書き出したかを監査ログに残す。AC-G08
 * 途中の数が給与に使われた時に、後から追えるようにするため。全員を締めた月は残さない
 * 保存の容量がいっぱいで残せない時も書き出しは止めず、残せなかったことを recorded で返す。AC-K14
 */
export function exportPayrollCsv(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
  options: PayrollExportOptions = {
    unconfirmedAccepted: false,
  },
) {
  const file = payrollCsvFileOf(dependencies, actor, month, options);
  const open = file.openEmployeeIds;
  const recorded =
    open.length === 0 ||
    recordAuditIfRoom(dependencies, {
      actorId: actor.id,
      action: "payroll.exportUnconfirmed",
      targetId: month,
      detail: `${month}分を、締めていない人が${open.length}人（${open.join("、")}）いる未確定のまま書き出した`,
    });
  return { ...file, recorded };
}

/** 初めの列の並びと見出し。会社で決めていない時の形 */
export const defaultPayrollLayout: readonly PayrollLayoutColumn[] =
  payrollColumns.map(([label, key]) => ({ key, label }));

const isPayrollKey = (key: string): key is keyof PayrollRow =>
  payrollColumns.some(([, k]) => k === key);

/** 見出しの長さの上限。給与ソフトの項目名に収まる長さにする */
export const maxPayrollLabelLength = 30;

/**
 * 列の並びと見出しの問題。無い時は undefined。要件 G-05、AC-G16
 * 1列以上、知っている列だけ、同じ列と同じ見出しは1回だけ、見出しは空でなく30文字まで、CSVを崩す改行と引用符を入れない
 */
export function payrollLayoutProblemOf(
  layout: readonly PayrollLayoutColumn[],
): string | undefined {
  if (layout.length === 0)
    return "給与向けのCSVには、1列以上を入れてください。";
  if (layout.some(({ key }) => !isPayrollKey(key))) {
    return "給与向けのCSVに、知らない列があります。";
  }
  if (new Set(layout.map(({ key }) => key)).size !== layout.length) {
    return "給与向けのCSVに、同じ列を2回入れられません。";
  }
  const labels = layout.map(({ label }) => label.trim());
  if (labels.some((label) => label === "")) {
    return "給与向けのCSVの見出しを入れてください。";
  }
  if (labels.some((label) => label.length > maxPayrollLabelLength)) {
    return `給与向けのCSVの見出しは、${maxPayrollLabelLength}文字までにしてください。`;
  }
  if (labels.some((label) => /[\r\n"]/.test(label))) {
    return '給与向けのCSVの見出しに、改行と「"」は使えません。';
  }
  if (new Set(labels).size !== labels.length) {
    return "給与向けのCSVに、同じ見出しを2回使えません。";
  }
  return undefined;
}

/** 監査ログの説明。見出しを並べる */
export const describePayrollLayout = (
  layout: readonly PayrollLayoutColumn[] | undefined,
) =>
  layout === undefined
    ? "初めの形"
    : layout
        .map(({ key, label }) => `${label}（${payrollColumnName(key)}）`)
        .join("、");

const payrollColumnName = (key: string) =>
  payrollColumns.find(([, k]) => k === key)?.[0] ?? key;

/**
 * 給与向けのCSV。会社で決めた列の並びと見出しで出す。決めていない時は初めの形。要件 G-05、AC-G16
 * 給与ソフトごとの決まった形は持たず、会社が取り込みの形に合わせて決める
 */
export function toPayrollCsv(
  rows: readonly PayrollRow[],
  timeFormat: PayrollTimeFormat = PayrollTimeFormat.minutes,
  layout: readonly PayrollLayoutColumn[] = defaultPayrollLayout,
) {
  const columns = layout.filter(
    (column): column is { key: keyof PayrollRow; label: string } =>
      isPayrollKey(column.key),
  );
  return toCsv([
    columns.map(({ label }) => label),
    ...rows.map((row) =>
      columns.map(({ key }) => payrollValueOf(row, key, timeFormat)),
    ),
  ]);
}
