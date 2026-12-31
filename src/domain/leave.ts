import { addDays } from "./calendar";

/*
 * 年次有給休暇の根拠。2026-12-13 に確かめた
 * - 付与日数と出勤率8割：労働基準法第39条第1項、第2項
 *   https://www.mhlw.go.jp/web/t_doc?dataId=73022000
 * - 年5日の時季指定（10日以上付与の人、基準日から1年以内）：第39条第7項
 * - 時効は発生日から2年：第115条。厚生労働省の資料 https://www.mhlw.go.jp/content/11201250/000551619.pdf
 * - 繰越分から先に使う：定めが無ければ繰越分からと推定する。厚生労働省のQ&A
 *   https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/yukyu/q6.html
 * - 管理簿は、時季、日数、基準日を人ごとに書き、年休を与えた期間中と、その期間の満了後5年（当分の間3年）保存する：
 *   労働基準法施行規則第24条の7、第71条 https://www.mhlw.go.jp/web/t_doc?dataId=73023000
 *   期間は基準日から1年：平成30年9月7日 基発0907第1号 https://www.mhlw.go.jp/content/000465064.pdf
 * - 時間単位の取得は年5日から引けない：兵庫労働局の資料
 *   https://jsite.mhlw.go.jp/hyogo-roudoukyoku/content/contents/002887204.pdf
 * - 半日の取得は1回0.5日として年5日から引ける：厚生労働省のQ&A
 *   https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/yukyu/q11.html
 * - 比例付与（週30時間未満かつ週4日以下の人の付与日数の表）：第39条第3項。厚生労働省の表
 *   https://work-holiday.mhlw.go.jp/kyuuka-sokushin/jigyousya.html
 * 法令と機能の対応表（docs/compliance/legal-matrix.md）の L-11、L-12、L-14、L-15、L-22
 */

export const annualLeaveTypeId = "annual";

export const LeaveUnit = {
  full: "full",
  morning: "morning",
  afternoon: "afternoon",
  /** 時間単位。子の看護等休暇と介護休暇（E-13、AC-E38）と、労使協定のある会社の年次有給休暇（E-06、AC-E41）で使う */
  hours: "hours",
} as const;

export type LeaveUnit = (typeof LeaveUnit)[keyof typeof LeaveUnit];

export const leaveUnitLabels: Readonly<Record<LeaveUnit, string>> = {
  full: "全日",
  morning: "午前半休",
  afternoon: "午後半休",
  hours: "時間単位",
};

/** 全日と半休の日数。時間単位は日数に入れず、子の看護等休暇と介護休暇の残りで時間として数える */
export const leaveDaysOf = (unit: LeaveUnit) =>
  unit === "full" ? 1 : unit === "hours" ? 0 : 0.5;

export type LeaveDetail = Readonly<{
  typeId: string;
  unit: LeaveUnit;
  /** 時間単位の時の時間数。1以上の整数 */
  hours?: number | undefined;
  /** 時間単位の年次有給休暇の、1日分の時間数。申請の日の所定労働時間を時間に切り上げたもの。E-06 */
  dayHours?: number | undefined;
}>;

/** 同じ日に両方は取れない休暇か。全日はほかのどれとも、半休は同じ半分と重なる。時間単位は、半休やほかの時間単位と合わせて取れる。不具合 D-107、AC-E48 */
export const leavesOverlap = (a: LeaveUnit, b: LeaveUnit) =>
  a === LeaveUnit.full || b === LeaveUnit.full || (isHalfDay(a) && a === b);

export const isHalfDay = (unit: LeaveUnit): unit is "morning" | "afternoon" =>
  unit === LeaveUnit.morning || unit === LeaveUnit.afternoon;

/** 昼をまたがない勤務の人の、半休の名前。保存する値は午前半休と午後半休と同じ。AC-E44 */
const shiftHalfLabels = {
  morning: "勤務の前半の半休",
  afternoon: "勤務の後半の半休",
} as const;

/** 画面で読む単位。時間単位は「2時間」のように時間数を出す。半休は、その日の勤務が昼をまたぐかで名前が替わる（leaveTextOn） */
export const leaveUnitText = (
  leave: Readonly<{ unit: LeaveUnit; hours?: number | undefined }>,
  acrossNoon = true,
) =>
  leave.unit === LeaveUnit.hours
    ? `${leave.hours ?? 0}時間`
    : isHalfDay(leave.unit) && !acrossNoon
      ? shiftHalfLabels[leave.unit]
      : leaveUnitLabels[leave.unit];

export type LeaveType = Readonly<{ id: string; name: string; paid: boolean }>;

/**
 * 年次有給休暇の残りから引く日数。時間単位は、時間数を1日分の時間数で割る。AC-E41
 * 年5日の取得には、時間単位を数えない（leaveDaysOf のまま。平30.12.28 基発1228第15号）
 */
export const annualDaysOf = (
  leave: Readonly<{
    unit: LeaveUnit;
    hours?: number | undefined;
    dayHours?: number | undefined;
  }>,
) =>
  leave.unit === "hours"
    ? (leave.hours ?? 0) / (leave.dayHours ?? 8)
    : leaveDaysOf(leave.unit);

/** 時間単位の年次有給休暇を取れる日数。1年に5日まで（第39条第4項） */
export const hourlyAnnualLeaveMaxDays = 5;

/** 取得した休暇。承認された休暇の申請から作る */
export type TakenLeave = Readonly<{
  date: string;
  typeId: string;
  unit: LeaveUnit;
  /** 時間単位の時の時間数 */
  hours?: number | undefined;
  /** 時間単位の年次有給休暇の、1日分の時間数。E-06 */
  dayHours?: number | undefined;
  /** 使用者の時季指定で決まった日。要件 E-12 */
  designated?: boolean | undefined;
  /** 計画的付与で決まった日。要件 E-15 */
  planned?: boolean | undefined;
}>;

/**
 * 基準日の前の期間の出勤率。人事・労務が数えて入れる。要件 E-11、受け入れ基準 AC-E10、AC-E11
 * 全労働日から、所定休日に働いた日、会社の都合の休業の日などを除く
 * 業務上の傷病の休業、育児休業、介護休業、産前産後の休業、年次有給休暇の日は出勤に数える（第39条第10項、昭22.9.13 発基17号）
 */
export type AttendanceRate = Readonly<{
  /** どの基準日の付与の出勤率か。YYYY-MM-DD */
  grantDate: string;
  /** 全労働日 */
  workDays: number;
  /** 出勤した日（出勤とみなす日を含む） */
  attendedDays: number;
}>;

/** 出勤率が8割未満か。割り算の誤差を避けて整数で比べる。第39条第1項 */
export const isBelowEightyPercent = (rate: AttendanceRate) =>
  rate.attendedDays * 10 < rate.workDays * 8;

/** 出勤率を百分率で。小数点以下は切り捨て。画面に出す時に使う */
export const attendancePercentOf = (rate: AttendanceRate) =>
  Math.floor((rate.attendedDays * 100) / rate.workDays);

export type AnnualLeaveGrant = Readonly<{
  grantDate: string;
  days: number;
  /** 比例付与の表で付与した。第39条第3項 */
  proportional?: boolean;
  /** 出勤率が8割未満で、この基準日には付与しなかった。days は0。第39条第1項、第2項 */
  belowAttendance?: AttendanceRate;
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
 * 週の日数で決める。週の日数が決まらず年の所定労働日数（年216日以下）で決める人は、年末の範囲の外（L-14）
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

/** 月を足す。足した先の月にその日が無い時は、その月の末日にする（民法第143条第2項） */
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
 * 人事・労務が入れた出勤率（attendanceOn）が8割未満の基準日には付与しない。勤続の年数は数え続けるので、次の基準日の日数は変わらない
 * 出勤率が入っていない基準日は、8割を満たすものとして付与する（法令より少なく付与しない側）
 */
export function annualLeaveGrants(
  hireDate: string,
  until: string,
  scheduleOn?: (date: string) => WeeklySchedule | undefined,
  attendanceOn?: (grantDate: string) => AttendanceRate | undefined,
): AnnualLeaveGrant[] {
  const grants: AnnualLeaveGrant[] = [];
  for (let index = 0; ; index += 1) {
    const months =
      grantTable[index]?.months ??
      maximumFromMonths + (index - grantTable.length) * monthsPerYear;
    const grantDate = addMonths(hireDate, months);
    if (grantDate > until) return grants;
    const { days, proportional } = grantDaysOf(index, scheduleOn?.(grantDate));
    const rate = attendanceOn?.(grantDate);
    const below = rate !== undefined && isBelowEightyPercent(rate);
    grants.push({
      grantDate,
      days: below ? 0 : days,
      ...(proportional ? { proportional } : {}),
      ...(below ? { belowAttendance: rate } : {}),
      expiresOn: addMonths(grantDate, 2 * monthsPerYear),
    });
  }
}

export type GrantBalance = AnnualLeaveGrant & Readonly<{ remaining: number }>;

/** その日に使える付与か。付与の日から、期限の前日まで */
const usableOn = (date: string) => (grant: AnnualLeaveGrant) =>
  grant.grantDate <= date && date < grant.expiresOn;

/**
 * until までの年次有給休暇の取得を、日の順に、その日に使える付与のうち古いものから引く
 * 使える付与が足りない取得は、引けなかった分として返す
 */
function consumeAnnualLeave(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  until: string,
) {
  const balances = grants.map((g) => ({ ...g, remaining: g.days }));
  let shortage = 0;
  [...taken]
    .filter((t) => t.typeId === annualLeaveTypeId && t.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((leave) => {
      let need = annualDaysOf(leave);
      balances.filter(usableOn(leave.date)).forEach((b) => {
        const used = Math.min(b.remaining, need);
        b.remaining -= used;
        need -= used;
      });
      shortage += need;
    });
  return { balances, shortage };
}

/**
 * その日の残日数。取得は日の順に、使える付与のうち古いものから引く
 * 使える付与が足りない取得は、引けなかった分として返す
 */
export function annualLeaveBalance(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  date: string,
) {
  const { balances, shortage } = consumeAnnualLeave(grants, taken, date);
  const usable = balances.filter(usableOn(date));
  return {
    grants: usable as readonly GrantBalance[],
    remaining: usable.reduce((sum, b) => sum + b.remaining, 0),
    shortage,
  };
}

/** 取得した年次有給休暇のうち、最後の日。無ければ from */
export const lastAnnualLeaveDate = (
  taken: readonly TakenLeave[],
  from: string,
) =>
  taken
    .filter((t) => t.typeId === annualLeaveTypeId)
    .reduce((last, t) => (t.date > last ? t.date : last), from);

/**
 * 承認済みの予定を引いた残日数。AC-E28
 * 今日より後の取得も、今の消化の順（日の順に、その日に使える付与のうち古いもの）で引く
 * - 付与の期限を過ぎた日の予定は、その付与から引かず、その日に使えるほかの付与から引く
 * - 付与の日より後の予定は、その日に残っている古い付与から先に引き、足りない分だけ新しい付与から引く
 * 返す残りは、今日の時点で使える付与の分。今日より後に付与される分から引く日数は fromFutureGrants に出す
 * grants には、予定の最後の日までの付与を渡す
 */
export function plannedAnnualLeaveBalance(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  today: string,
) {
  const until = lastAnnualLeaveDate(taken, today);
  const { balances, shortage } = consumeAnnualLeave(grants, taken, until);
  const usable = balances.filter(usableOn(today));
  const plannedDays = taken
    .filter((t) => t.typeId === annualLeaveTypeId && t.date > today)
    .reduce((sum, t) => sum + annualDaysOf(t), 0);
  const fromFutureGrants = balances
    .filter((b) => b.grantDate > today)
    .reduce((sum, b) => sum + b.days - b.remaining, 0);
  return {
    grants: usable as readonly GrantBalance[],
    remaining: usable.reduce((sum, b) => sum + b.remaining, 0),
    /** 今日より後の承認済みの年次有給休暇の日数。半日は0.5日 */
    plannedDays,
    /** 予定のうち、今日より後に付与される分から引く日数 */
    fromFutureGrants,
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
  /** 今日までに取った日数。先の日付の承認済みの休暇は入れない。不具合 D-024 */
  takenDays: number;
  /** 期限までの、先の日付の承認済みの休暇の日数 */
  plannedDays: number;
  /** 期限の3か月前を過ぎて、取った日と予定を足しても5日に足りない。3か月前は、残りを時季指定で取らせる時間を残すため */
  needsNotice: boolean;
  /** 期限を過ぎて5日に足りない */
  missed: boolean;
}>;

/**
 * その休暇を、today までに取ったか。承認済みでも先の日付は予定で、取得に数えない。今日の休暇は取ったと数える
 * 不具合 D-024：先の日付の有休を取得として数え、年5日を満たしたように見えていた
 */
export function isTakenBy(leave: Readonly<{ date: string }>, today: string) {
  return leave.date <= today;
}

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
      const inPeriod = taken.filter(
        (t) =>
          t.typeId === annualLeaveTypeId &&
          grant.grantDate <= t.date &&
          t.date < deadline,
      );
      const daysOf = (items: readonly TakenLeave[]) =>
        items.reduce((sum, t) => sum + leaveDaysOf(t.unit), 0);
      // 取ったと数えるのは今日までの日だけ。先の予定は、取るまで取得に入れない。D-024
      const takenDays = daysOf(inPeriod.filter((t) => isTakenBy(t, today)));
      const plannedDays = daysOf(inPeriod.filter((t) => !isTakenBy(t, today)));
      const short = takenDays < requiredAnnualLeaveDays;
      const shortWithPlan = takenDays + plannedDays < requiredAnnualLeaveDays;
      const noticeFrom = addMonths(deadline, -noticeMonthsBeforeDeadline);
      return {
        grantDate: grant.grantDate,
        deadline,
        takenDays,
        plannedDays,
        needsNotice: shortWithPlan && noticeFrom <= today && today < deadline,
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

/** 管理簿を残す、年休を与えた期間の満了後の年数。施行規則第24条の7は5年、第71条で当分の間3年 */
export const ledgerRetentionYears = 3;

/** 年次有給休暇の管理簿の1行。基準日ごとに、その期間の時季（取得日）と日数を書く。施行規則第24条の7 */
export type LeaveLedgerRow = Readonly<{
  grant: AnnualLeaveGrant;
  /** この日の前日までが、年休を与えた期間。基準日から1年 */
  periodEndsOn: string;
  /** 期間に取った年次有給休暇。日の順 */
  taken: readonly TakenLeave[];
  /** 期間に取った日数。半日は0.5日 */
  takenDays: number;
  /** 時効で消えた日数。まだ期限が来ていなければ undefined */
  expiredDays: number | undefined;
  /**
   * この付与から使った日数。古い付与から先に使うので、期間の取得日数と違うことがある（D-058）
   * 付与日数＝この付与から使った日数＋時効で消えた日数＋残り
   */
  usedDays: number;
  /** 今日の残り。期限が来た付与は0 */
  remainingDays: number;
}>;

/**
 * 管理簿。年休を与えた期間（基準日から1年）の満了後3年までの付与を載せる。AC-E05、AC-E27
 * 期間の満了後3年を過ぎた付与は、保存の義務が無いので載せない
 */
export function leaveLedgerOf(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  today: string,
): LeaveLedgerRow[] {
  return grants
    .filter((grant) => grant.grantDate <= today)
    .map((grant) => ({
      grant,
      periodEndsOn: addMonths(grant.grantDate, monthsPerYear),
    }))
    .filter(
      ({ periodEndsOn }) =>
        today < addMonths(periodEndsOn, ledgerRetentionYears * monthsPerYear),
    )
    .map(({ grant, periodEndsOn }) => {
      // 管理簿の時季は、取った日だけを載せる。先の予定は取った日に載る。D-024
      const inPeriod = taken
        .filter(
          (t) =>
            t.typeId === annualLeaveTypeId &&
            grant.grantDate <= t.date &&
            t.date < periodEndsOn &&
            isTakenBy(t, today),
        )
        .toSorted((a, b) => a.date.localeCompare(b.date));
      const expiredDays = expiredDaysOf(grant, grants, taken, today);
      const remainingDays =
        expiredDays === undefined
          ? (annualLeaveBalance(grants, taken, today).grants.find(
              (g) => g.grantDate === grant.grantDate,
            )?.remaining ?? 0)
          : 0;
      return {
        grant,
        periodEndsOn,
        taken: inPeriod,
        takenDays: inPeriod.reduce((sum, t) => sum + leaveDaysOf(t.unit), 0),
        expiredDays,
        usedDays: grant.days - (expiredDays ?? 0) - remainingDays,
        remainingDays,
      };
    });
}

/** 期限の前日。画面に出す時に使う */
export const lastDayBefore = (date: string) => addDays(date, -1);

/**
 * その日を含む1年（その日までの最後の付与の日から1年）に取った、時間単位の年次有給休暇の時間数
 * 1年に5日分まで。繰り越した分も含めて5日まで（平21.5.29 基発0529001号）。付与が無ければ0。AC-E41
 */
export function hourlyAnnualLeaveHoursIn(
  grants: readonly AnnualLeaveGrant[],
  taken: readonly TakenLeave[],
  date: string,
) {
  const grant = grants
    .filter((g) => g.grantDate <= date)
    .reduce<AnnualLeaveGrant | undefined>(
      (last, g) =>
        last === undefined || g.grantDate > last.grantDate ? g : last,
      undefined,
    );
  if (grant === undefined) return 0;
  const end = addMonths(grant.grantDate, monthsPerYear);
  return taken
    .filter(
      (t) =>
        t.typeId === annualLeaveTypeId &&
        t.unit === LeaveUnit.hours &&
        grant.grantDate <= t.date &&
        t.date < end,
    )
    .reduce((sum, t) => sum + (t.hours ?? 0), 0);
}

/**
 * 年次有給休暇の残りや予定の日数を読む。全日と半日だけなら「9.5日」、時間単位で端が出たら「9日と6時間」
 * 時間は、その人の1日分の時間数で出す。AC-E41
 */
export function annualLeaveAmountText(days: number, dayHours?: number) {
  const rounded = Math.round(days * 1_000_000) / 1_000_000;
  if (dayHours === undefined || Number.isInteger(rounded * 2)) {
    return `${rounded}日`;
  }
  const sign = rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  let whole = Math.floor(absolute);
  let hours = Math.round((absolute - whole) * dayHours);
  if (hours >= dayHours) {
    whole += 1;
    hours = 0;
  }
  return hours === 0 ? `${sign}${whole}日` : `${sign}${whole}日と${hours}時間`;
}
