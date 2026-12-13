import { addDays } from "./calendar";

/*
 * 年次有給休暇の根拠。2026-12-13 に確かめた
 * - 付与日数と出勤率8割：労働基準法第39条第1項、第2項
 *   https://www.mhlw.go.jp/web/t_doc?dataId=73022000
 * - 年5日の時季指定（10日以上付与の人、基準日から1年以内）：第39条第7項
 * - 時効は発生日から2年：第115条。厚生労働省の資料 https://www.mhlw.go.jp/content/11201250/000551619.pdf
 * - 繰越分から先に使う：定めが無ければ繰越分からと推定する。厚生労働省のQ&A
 *   https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/yukyu/q6.html
 * - 管理簿は3年保存：厚生労働省の資料 https://www.mhlw.go.jp/content/000350327.pdf
 * - 時間単位の取得は年5日から引けない：兵庫労働局の資料
 *   https://jsite.mhlw.go.jp/hyogo-roudoukyoku/content/contents/002887204.pdf
 * - 半日の取得は1回0.5日として年5日から引ける：厚生労働省のQ&A
 *   https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/yukyu/q11.html
 * - 比例付与（週30時間未満かつ週4日以下の人の付与日数の表）：第39条第3項。厚生労働省の表
 *   https://work-holiday.mhlw.go.jp/kyuuka-sokushin/jigyousya.html
 * 法令と機能の対応表（docs/compliance/legal-matrix.md）の L-11、L-12、L-14、L-22
 */

export const annualLeaveTypeId = "annual";

export const LeaveUnit = {
  full: "full",
  morning: "morning",
  afternoon: "afternoon",
} as const;

export type LeaveUnit = (typeof LeaveUnit)[keyof typeof LeaveUnit];

export const leaveUnitLabels: Readonly<Record<LeaveUnit, string>> = {
  full: "全日",
  morning: "午前半休",
  afternoon: "午後半休",
};

export const leaveDaysOf = (unit: LeaveUnit) => (unit === "full" ? 1 : 0.5);

export type LeaveDetail = Readonly<{ typeId: string; unit: LeaveUnit }>;

export type LeaveType = Readonly<{ id: string; name: string; paid: boolean }>;

/** 取得した休暇。承認された休暇の申請から作る */
export type TakenLeave = Readonly<{
  date: string;
  typeId: string;
  unit: LeaveUnit;
}>;

export type AnnualLeaveGrant = Readonly<{
  grantDate: string;
  days: number;
  /** 比例付与の表で付与した。第39条第3項 */
  proportional?: boolean;
  /** この日から使えない。付与の日から2年 */
  expiresOn: string;
}>;

/** 継続勤務の月数ごとの付与日数。第39条第1項、第2項 */
const grantTable = [
  { months: 6, days: 10 },
  { months: 18, days: 11 },
  { months: 30, days: 12 },
  { months: 42, days: 14 },
  { months: 54, days: 16 },
  { months: 66, days: 18 },
] as const;
const maximumDays = 20;
const maximumFromMonths = 78;
const monthsPerYear = 12;

/** 週の所定労働日数と所定労働時間の分。基準日の勤務形態から作る */
export type WeeklySchedule = Readonly<{ days: number; minutes: number }>;

/**
 * 比例付与の表。週の所定労働日数ごとに、継続勤務6か月、1年6か月、…、6年6か月以上の付与日数
 * 第39条第3項。厚生労働省の表で 2026-12-13 に確かめた
 */
const proportionalTable: Readonly<Record<number, readonly number[]>> = {
  4: [7, 8, 9, 10, 12, 13, 15],
  3: [5, 6, 6, 8, 9, 10, 11],
  2: [3, 4, 4, 5, 6, 6, 7],
  1: [1, 2, 2, 2, 3, 3, 3],
};
const proportionalMaximumWeeklyDays = 4;
const proportionalBelowWeeklyMinutes = 30 * 60;

/**
 * 比例付与の対象か。週の所定労働時間が30時間未満で、週の所定労働日数が4日以下
 * 暫定：年の所定労働日数で決める人（年216日以下）は扱わない。週の日数で決める
 */
export const isProportional = (schedule: WeeklySchedule) =>
  schedule.minutes < proportionalBelowWeeklyMinutes &&
  schedule.days <= proportionalMaximumWeeklyDays;

/** 何回目の付与か（0から）と、基準日の週の所定から、付与日数を決める */
function grantDaysOf(index: number, schedule: WeeklySchedule | undefined) {
  if (schedule && isProportional(schedule)) {
    const row = proportionalTable[schedule.days] ?? [];
    return {
      days: row[Math.min(index, row.length - 1)] ?? 0,
      proportional: true,
    };
  }
  return { days: grantTable[index]?.days ?? maximumDays, proportional: false };
}

/** 月を足す。足した先の月にその日が無い時は、その月の末日にする。暫定 */
export function addMonths(date: string, months: number) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const total = year * monthsPerYear + (month - 1) + months;
  const targetYear = Math.floor(total / monthsPerYear);
  const targetMonth = (total % monthsPerYear) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(day, lastDay))}`;
}

/**
 * 入社日から、その日までに付与される年次有給休暇
 * 付与日数は、基準日の週の所定（scheduleOn）で決める。週の所定が無い時は通常の付与
 * 暫定：出勤率8割以上を満たすものとして数える。出勤率の計算は後で作る
 */
export function annualLeaveGrants(
  hireDate: string,
  until: string,
  scheduleOn?: (date: string) => WeeklySchedule | undefined,
): AnnualLeaveGrant[] {
  const grants: AnnualLeaveGrant[] = [];
  for (let index = 0; ; index += 1) {
    const months =
      grantTable[index]?.months ??
      maximumFromMonths + (index - grantTable.length) * monthsPerYear;
    const grantDate = addMonths(hireDate, months);
    if (grantDate > until) return grants;
    const { days, proportional } = grantDaysOf(index, scheduleOn?.(grantDate));
    grants.push({
      grantDate,
      days,
      ...(proportional ? { proportional } : {}),
      expiresOn: addMonths(grantDate, 2 * monthsPerYear),
    });
  }
}

export type GrantBalance = AnnualLeaveGrant & Readonly<{ remaining: number }>;

/**
 * その日の残日数。取得は日の順に、使える付与のうち古いものから引く
 * 使える付与が足りない取得は、引けなかった分として返す
 */
export function annualLeaveBalance(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  date: string,
) {
  const balances = grants.map((g) => ({ ...g, remaining: g.days }));
  let shortage = 0;
  [...taken]
    .filter((t) => t.typeId === annualLeaveTypeId && t.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((leave) => {
      let need = leaveDaysOf(leave.unit);
      balances
        .filter((b) => b.grantDate <= leave.date && leave.date < b.expiresOn)
        .forEach((b) => {
          const used = Math.min(b.remaining, need);
          b.remaining -= used;
          need -= used;
        });
      shortage += need;
    });
  const usable = balances.filter(
    (b) => b.grantDate <= date && date < b.expiresOn,
  );
  return {
    grants: usable as readonly GrantBalance[],
    remaining: usable.reduce((sum, b) => sum + b.remaining, 0),
    shortage,
  };
}

export const requiredAnnualLeaveDays = 5;
const minimumGrantForObligation = 10;
const noticeMonthsBeforeDeadline = 3;

export type FiveDayStatus = Readonly<{
  grantDate: string;
  /** この日の前日までに5日を取る */
  deadline: string;
  takenDays: number;
  /** 期限の3か月前を過ぎて5日に足りない。暫定：3か月前は暫定案 */
  needsNotice: boolean;
  /** 期限を過ぎて5日に足りない */
  missed: boolean;
}>;

/** 10日以上付与された基準日ごとの、年5日の取得の状況。第39条第7項 */
export function fiveDayStatuses(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  today: string,
  judgedFrom?: string,
): FiveDayStatus[] {
  return grants
    .filter((g) => g.days >= minimumGrantForObligation && g.grantDate <= today)
    .filter(
      (g) =>
        judgedFrom === undefined ||
        judgedFrom < addMonths(g.grantDate, monthsPerYear),
    )
    .map((grant) => {
      const deadline = addMonths(grant.grantDate, monthsPerYear);
      const takenDays = taken
        .filter(
          (t) =>
            t.typeId === annualLeaveTypeId &&
            grant.grantDate <= t.date &&
            t.date < deadline,
        )
        .reduce((sum, t) => sum + leaveDaysOf(t.unit), 0);
      const short = takenDays < requiredAnnualLeaveDays;
      const noticeFrom = addMonths(deadline, -noticeMonthsBeforeDeadline);
      return {
        grantDate: grant.grantDate,
        deadline,
        takenDays,
        needsNotice: short && noticeFrom <= today && today < deadline,
        missed: short && deadline <= today,
      };
    });
}

/** その付与分のうち、使われずに時効で消えた日数。まだ期限が来ていなければ undefined */
export function expiredDaysOf(
  grant: AnnualLeaveGrant,
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  today: string,
) {
  if (today < grant.expiresOn) return undefined;
  const lastDay = addDays(grant.expiresOn, -1);
  return (
    annualLeaveBalance(grants, taken, lastDay).grants.find(
      (g) => g.grantDate === grant.grantDate,
    )?.remaining ?? 0
  );
}

/** 管理簿に載せる付与。保存期間の3年（当分の間）に合わせ、3年より前の付与は載せない。暫定 */
export function ledgerGrantsOf(
  grants: readonly AnnualLeaveGrant[],
  today: string,
) {
  const from = addMonths(today, -36);
  return grants.filter((g) => g.grantDate >= from);
}

/** 期限の前日。画面に出す時に使う */
export const lastDayBefore = (date: string) => addDays(date, -1);
