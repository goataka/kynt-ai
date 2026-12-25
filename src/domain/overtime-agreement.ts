/*
 * 36協定の上限の根拠。2026-12-13 に確かめた
 * - 時間外労働は月45時間、年360時間まで。休日労働は含めない：労働基準法第36条第4項
 * - 特別条項：年720時間以内、月45時間を超えるのは年6か月まで：第36条第5項
 * - 時間外と休日労働の合計は月100時間未満、2から6か月の平均で80時間以内。特別条項の有無によらない：第36条第6項
 *   https://www.mhlw.go.jp/web/t_doc?dataId=73022000
 *   厚生労働省「働き方改革関連法のあらまし（改正労働基準法編）」 https://www.mhlw.go.jp/content/000611834.pdf
 * - 管理監督者には第36条の上限は掛からない：第41条第2号
 * - 自動車の運転の業務：特別条項の年の上限は960時間。休日労働を含む月100時間未満、2から6か月平均80時間以内、
 *   月45時間を超えるのは年6か月までは当てはめない：第140条（2024年4月から）
 * 法令と機能の対応表（docs/compliance/legal-matrix.md）の L-04、L-05
 */

import { closingPeriodOf, daysOf } from "./closing";

const hour = 60;

/** 法令の上限。協定はこれより小さくできるが、大きくはできない */
export const legalOvertimeCaps = {
  monthlyMinutes: 45 * hour,
  yearlyMinutes: 360 * hour,
  specialYearlyMinutes: 720 * hour,
  /** 時間外と休日労働の合計。この値に達すると違反（未満） */
  monthlyWithHolidayMinutes: 100 * hour,
  /** 2から6か月の平均。この値を超えると違反（以内） */
  averageWithHolidayMinutes: 80 * hour,
  specialMonthsPerYear: 6,
  /** 自動車の運転の業務の、特別条項の年の上限。第140条。L-52 */
  driverSpecialYearlyMinutes: 960 * hour,
} as const;

export type OvertimeAgreement = Readonly<{
  /** 対象期間の起算月。1から12 */
  startMonth: number;
  monthlyLimitMinutes: number;
  yearlyLimitMinutes: number;
  /** 特別条項。無い時は undefined */
  specialClause:
    | Readonly<{
        yearlyLimitMinutes: number;
        /** 時間外と休日労働の合計が、この時間に達すると上限超過。100時間まで */
        monthlyWithHolidayCapMinutes: number;
        monthsPerYear: number;
        /**
         * 自動車の運転の業務に就く人の、特別条項の年の上限。960時間まで。無い時は960時間
         * 協定で960時間より短く決めた会社が入れる。要件 F-15、AC-F35。前の版で保存した協定には無い
         */
        driverYearlyLimitMinutes?: number | undefined;
      }>
    | undefined;
  /**
   * 協定の有効期間の始まりと終わり（YYYY-MM-DD）。届け出た協定の期間を入れる。無い時は、入れるよう知らせる（D-068）
   * 要件 F-12、受け入れ基準 AC-F28、AC-F29。前の版で保存した協定には無い
   */
  validFrom?: string | undefined;
  validTo?: string | undefined;
  /**
   * 上限の何%で予告するか。50から95の整数。無い時は80（8割）。要件 F-05、AC-F33
   * 前の版で保存した協定には無い
   */
  warningPercent?: number | undefined;
}>;

/** 有効期間が切れる何日前から予告するか。新しい協定を結んで届け出る間をとる（AIの判断） */
export const agreementExpiryNoticeDays = 30;

export type AgreementValidity =
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "expiring"; validTo: string; daysLeft: number }>
  | Readonly<{ kind: "expired"; validTo: string }>;

/**
 * 協定の有効期間の見張り。切れる30日前から予告し、切れた後は知らせる
 * 協定の無い時間外と休日労働は第32条と第35条の違反になる（第36条第1項）。要件 F-12
 * 有効期間は協定に定めることが決まっている（労働基準法施行規則第17条第1項第1号。労働協約による協定は除く）。入っていない時は、見張れないので入れるよう知らせる。不具合 D-068、AC-F42
 */
export function agreementValidityOf(
  agreement: OvertimeAgreement,
  today: string,
): AgreementValidity | undefined {
  const { validTo } = agreement;
  if (validTo === undefined) return { kind: "missing" };
  if (today > validTo) return { kind: "expired", validTo };
  const daysLeft = Math.round(
    (Date.parse(`${validTo}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86_400_000,
  );
  return daysLeft <= agreementExpiryNoticeDays
    ? { kind: "expiring", validTo, daysLeft }
    : undefined;
}

/** 4月起算で、法令の上限いっぱいの特別条項つき協定とする。会社ごとの協定の設定（要件 F-05）は年末の範囲の外 */
export const defaultOvertimeAgreement: OvertimeAgreement = {
  startMonth: 4,
  monthlyLimitMinutes: legalOvertimeCaps.monthlyMinutes,
  yearlyLimitMinutes: legalOvertimeCaps.yearlyMinutes,
  specialClause: {
    yearlyLimitMinutes: legalOvertimeCaps.specialYearlyMinutes,
    monthlyWithHolidayCapMinutes: legalOvertimeCaps.monthlyWithHolidayMinutes,
    monthsPerYear: legalOvertimeCaps.specialMonthsPerYear,
  },
};

/** 協定の値が法令の上限を超えていないかを確かめ、超えている点を返す */
export function agreementProblemsOf(agreement: OvertimeAgreement): string[] {
  const special = agreement.specialClause;
  return [
    agreement.startMonth >= 1 && agreement.startMonth <= 12
      ? undefined
      : "起算月は1から12です。",
    agreement.monthlyLimitMinutes <= legalOvertimeCaps.monthlyMinutes
      ? undefined
      : "月の上限は45時間までです。",
    agreement.yearlyLimitMinutes <= legalOvertimeCaps.yearlyMinutes
      ? undefined
      : "年の上限は360時間までです。",
    special === undefined ||
    special.yearlyLimitMinutes <= legalOvertimeCaps.specialYearlyMinutes
      ? undefined
      : "特別条項の年の上限は720時間までです。",
    special === undefined ||
    special.monthlyWithHolidayCapMinutes <=
      legalOvertimeCaps.monthlyWithHolidayMinutes
      ? undefined
      : "特別条項の月の上限は、休日労働を含めて100時間未満です。",
    special === undefined ||
    special.monthsPerYear <= legalOvertimeCaps.specialMonthsPerYear
      ? undefined
      : "月の上限を超えられるのは年6か月までです。",
    special?.driverYearlyLimitMinutes === undefined ||
    (Number.isInteger(special.driverYearlyLimitMinutes) &&
      special.driverYearlyLimitMinutes > 0 &&
      special.driverYearlyLimitMinutes <=
        legalOvertimeCaps.driverSpecialYearlyMinutes)
      ? undefined
      : "運転の業務の人の特別条項の年の上限は、960時間までです。",
    agreement.warningPercent === undefined ||
    (Number.isInteger(agreement.warningPercent) &&
      agreement.warningPercent >= warningPercentRange.min &&
      agreement.warningPercent <= warningPercentRange.max)
      ? undefined
      : `予告の割合は${warningPercentRange.min}から${warningPercentRange.max}%の整数です。`,
    (agreement.validFrom === undefined) === (agreement.validTo === undefined)
      ? undefined
      : "有効期間は、始まりと終わりの両方を入れてください。",
    agreement.validFrom === undefined ||
    agreement.validTo === undefined ||
    agreement.validFrom <= agreement.validTo
      ? undefined
      : "有効期間の終わりは、始まりより後にしてください。",
  ].filter((problem) => problem !== undefined);
}

/**
 * 自動車の運転の業務に就く人の協定。特別条項があれば、年の上限を協定で決めた運転の業務の上限とし、
 * 決めていない時は法令の上限の960時間とする。AC-F22、AC-F35
 */
function driverAgreementOf(agreement: OvertimeAgreement): OvertimeAgreement {
  const special = agreement.specialClause;
  return special === undefined
    ? agreement
    : {
        ...agreement,
        specialClause: {
          ...special,
          yearlyLimitMinutes:
            special.driverYearlyLimitMinutes ??
            legalOvertimeCaps.driverSpecialYearlyMinutes,
        },
      };
}

/** ある人のある月の時間。勤務表の計算か、移行した月の合計から作る */
export type MonthlyOvertime = Readonly<{
  month: string;
  /** 法定外。法定休日の労働は含めない */
  legalOvertimeMinutes: number;
  legalHolidayMinutes: number;
  /** 休憩を除いた労働時間。法定休日の労働を含む。裁量労働の労働日はみなし時間 */
  workingMinutes: number;
  /**
   * 実際に働いた時間。法定休日の労働を含む。労働時間の状況の把握（月80時間）に使う。L-41
   * 移行した月の合計には無く、その時は workingMinutes を使う
   */
  actualMinutes?: number | undefined;
  /**
   * 副業や兼業の相手の会社で、通算して時間外と休日労働になった時間の申告。
   * 休日労働を含む月100時間未満と、2から6か月の平均80時間以内にだけ足す。要件 C-11、AC-C37、L-56
   */
  otherEmployerMinutes?: number | undefined;
}>;

export function addMonthsTo(month: string, count: number) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (value - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** その月を含む協定の対象期間の、起算月からその月までの月 */
export function agreementMonthsUntil(month: string, startMonth: number) {
  const value = Number(month.slice(5, 7));
  const back = (value - startMonth + 12) % 12;
  return Array.from({ length: back + 1 }, (_, i) =>
    addMonthsTo(month, i - back),
  );
}

export const OvertimeAlertKind = {
  monthlyNear: "monthlyNear",
  monthlyOver: "monthlyOver",
  yearlyNear: "yearlyNear",
  yearlyOver: "yearlyOver",
  specialYearlyNear: "specialYearlyNear",
  specialYearlyOver: "specialYearlyOver",
  withHolidayNear: "withHolidayNear",
  withHolidayOver: "withHolidayOver",
  averageOver: "averageOver",
  specialMonthsOver: "specialMonthsOver",
  /** 月45時間を超えた月が年6回に達し、残りの月は超えられない。不具合 D-010、AC-F20 */
  specialMonthsNear: "specialMonthsNear",
  /** 月末の見込みが月の上限に近い。要件 F-07 */
  monthlyForecast: "monthlyForecast",
} as const;
export type OvertimeAlertKind =
  (typeof OvertimeAlertKind)[keyof typeof OvertimeAlertKind];

export type OvertimeAlert = Readonly<{
  kind: OvertimeAlertKind;
  /** warning は予告。exceeded は上限超過で、経営者にも知らせる */
  level: "warning" | "exceeded";
  message: string;
}>;

/** 上限の8割に達したら予告する（業務要件の回答、0045）。会社ごとに50から95%で変えられる（要件 F-05、AC-F33） */
export const defaultWarningPercent = 80;
export const warningPercentRange = { min: 50, max: 95 } as const;

/** その協定の予告の割合（0.5から0.95） */
export const warningRatioOf = (agreement: OvertimeAgreement) =>
  (agreement.warningPercent ?? defaultWarningPercent) / 100;

/** 予告の割合の読み方。10の倍数は「8割」、ほかは「85%」 */
export function warningPercentLabel(agreement: OvertimeAgreement) {
  const percent = agreement.warningPercent ?? defaultWarningPercent;
  return percent % 10 === 0 ? `${percent / 10}割` : `${percent}%`;
}
/** 時間外と休日労働の合計は、80時間で月100時間未満の予告をする。AC-F04 */
const withHolidayWarningMinutes = 80 * hour;

const hoursOf = (minutes: number) => {
  const h = Math.floor(minutes / hour);
  const m = minutes % hour;
  return m === 0 ? `${h}時間` : `${h}時間${m}分`;
};

/** 副業や兼業の相手の会社の申告を足した時に、知らせに添える言葉。AC-C37 */
const otherNote = (m: MonthlyOvertime) =>
  (m.otherEmployerMinutes ?? 0) > 0
    ? `（ほかの会社の申告${hoursOf(m.otherEmployerMinutes ?? 0)}を含む）`
    : "";

const withHolidayOf = (m: MonthlyOvertime) =>
  m.legalOvertimeMinutes +
  m.legalHolidayMinutes +
  (m.otherEmployerMinutes ?? 0);

export type OvertimeStatus = Readonly<{
  month: string;
  monthlyMinutes: number;
  yearlyMinutes: number;
  withHolidayMinutes: number;
  /** 2から6か月の平均のうち、いちばん大きいもの */
  maxAverageMinutes: number;
  /** 対象期間で、月の上限を超えた月の数 */
  monthsOverLimit: number;
  alerts: readonly OvertimeAlert[];
}>;

/**
 * その月の36協定の状況。history は月の古い順で、その月と、少なくとも前の5か月と対象期間の起算月からの月を含む
 * 無い月は0時間とする
 * driver は自動車の運転の業務に就く人。特別条項の年の上限を960時間とし、休日労働を含む月100時間未満、
 * 2から6か月平均80時間以内、月45時間を超えるのは年6か月までは見ない。AC-F22、L-52
 * isDisasterRecoveryMonth は、建設の事業の災害の復旧と復興の業務に就いた月か。その月は休日労働を含む月100時間未満を見ない。
 * 2から6か月平均80時間以内は、平均に入る月がどれもその業務の月でない時だけ見る（業務の月の時間で、業務の外の月に知らせを出さない。AIの判断）。AC-F34、L-53
 */
export function overtimeStatusOf(
  generalAgreement: OvertimeAgreement,
  month: string,
  history: readonly MonthlyOvertime[],
  driver = false,
  isDisasterRecoveryMonth: (month: string) => boolean = () => false,
): OvertimeStatus {
  // 休日労働を含む月100時間未満を見ない月。運転の業務の人と、建設の災害の復旧と復興の業務の月
  const withoutHolidayCaps = driver || isDisasterRecoveryMonth(month);
  const agreement = driver
    ? driverAgreementOf(generalAgreement)
    : generalAgreement;
  const of = (m: string) =>
    history.find((h) => h.month === m) ?? {
      month: m,
      legalOvertimeMinutes: 0,
      legalHolidayMinutes: 0,
      workingMinutes: 0,
    };
  const current = of(month);
  const yearMonths = agreementMonthsUntil(month, agreement.startMonth).map(of);
  const monthlyMinutes = current.legalOvertimeMinutes;
  const yearlyMinutes = yearMonths.reduce(
    (total, m) => total + m.legalOvertimeMinutes,
    0,
  );
  const withHolidayMinutes = withHolidayOf(current);
  const averages = [2, 3, 4, 5, 6].map((count) => {
    const months = Array.from({ length: count }, (_, i) =>
      of(addMonthsTo(month, -i)),
    );
    const total = months.reduce((sum, m) => sum + withHolidayOf(m), 0);
    return {
      count,
      minutes: Math.floor(total / count),
      over: total > legalOvertimeCaps.averageWithHolidayMinutes * count,
      // 平均に入る月に、災害の復旧と復興の業務の月があるか
      hasDisasterMonth: months.some((m) => isDisasterRecoveryMonth(m.month)),
    };
  });
  const maxAverageMinutes = Math.max(...averages.map((a) => a.minutes));
  const monthsOverLimit = yearMonths.filter(
    (m) => m.legalOvertimeMinutes > agreement.monthlyLimitMinutes,
  ).length;
  const special = agreement.specialClause;
  const alerts: OvertimeAlert[] = [];
  const add = (
    kind: OvertimeAlertKind,
    level: OvertimeAlert["level"],
    message: string,
  ) => alerts.push({ kind, level, message });

  // 月の時間外。AC-F01、AC-F02
  if (monthlyMinutes > agreement.monthlyLimitMinutes) {
    add(
      OvertimeAlertKind.monthlyOver,
      "exceeded",
      special && !driver
        ? `${month}の時間外が${hoursOf(monthlyMinutes)}で、月${hoursOf(agreement.monthlyLimitMinutes)}の上限を超えました。特別条項による延長で、対象期間の${monthsOverLimit}回目です。`
        : `${month}の時間外が${hoursOf(monthlyMinutes)}で、月${hoursOf(agreement.monthlyLimitMinutes)}の上限を超えました。`,
    );
  } else if (
    monthlyMinutes >=
    agreement.monthlyLimitMinutes * warningRatioOf(agreement)
  ) {
    add(
      OvertimeAlertKind.monthlyNear,
      "warning",
      `${month}の時間外が${hoursOf(monthlyMinutes)}になり、月${hoursOf(agreement.monthlyLimitMinutes)}の上限に近づいています。`,
    );
  }

  // 年の時間外。AC-F03
  if (yearlyMinutes > agreement.yearlyLimitMinutes) {
    if (special === undefined) {
      add(
        OvertimeAlertKind.yearlyOver,
        "exceeded",
        `対象期間の時間外が${hoursOf(yearlyMinutes)}で、年${hoursOf(agreement.yearlyLimitMinutes)}の上限を超えました。`,
      );
    }
  } else if (
    yearlyMinutes >=
    agreement.yearlyLimitMinutes * warningRatioOf(agreement)
  ) {
    add(
      OvertimeAlertKind.yearlyNear,
      "warning",
      `対象期間の時間外が${hoursOf(yearlyMinutes)}になり、年${hoursOf(agreement.yearlyLimitMinutes)}の上限に近づいています。`,
    );
  }
  if (special) {
    if (yearlyMinutes > special.yearlyLimitMinutes) {
      add(
        OvertimeAlertKind.specialYearlyOver,
        "exceeded",
        `対象期間の時間外が${hoursOf(yearlyMinutes)}で、特別条項の年${hoursOf(special.yearlyLimitMinutes)}の上限を超えました。`,
      );
    } else if (
      yearlyMinutes >=
      special.yearlyLimitMinutes * warningRatioOf(agreement)
    ) {
      add(
        OvertimeAlertKind.specialYearlyNear,
        "warning",
        `対象期間の時間外が${hoursOf(yearlyMinutes)}になり、特別条項の年${hoursOf(special.yearlyLimitMinutes)}の上限に近づいています。`,
      );
    }
    // 月45時間を超えた月の数。AC-F06。運転の業務には当てはめない
    if (!driver && monthsOverLimit > special.monthsPerYear) {
      add(
        OvertimeAlertKind.specialMonthsOver,
        "exceeded",
        `月の上限を超えた月が、対象期間で${monthsOverLimit}回になりました。年${special.monthsPerYear}回までです。`,
      );
    } else if (!driver && monthsOverLimit === special.monthsPerYear) {
      // ほかの上限と同じく、超える前に予告する。不具合 D-010、AC-F20
      add(
        OvertimeAlertKind.specialMonthsNear,
        "warning",
        `月の上限を超えた月が、対象期間で${monthsOverLimit}回になりました。年${special.monthsPerYear}回までのため、対象期間の残りの月は、月${hoursOf(agreement.monthlyLimitMinutes)}を超えられません。`,
      );
    }
  }

  // 休日労働を含む月の合計。特別条項の有無によらない。AC-F04。運転の業務と、建設の災害の復旧と復興の業務には当てはめない
  const overWithHoliday =
    !withoutHolidayCaps &&
    (withHolidayMinutes >= legalOvertimeCaps.monthlyWithHolidayMinutes ||
      (special !== undefined &&
        withHolidayMinutes >= special.monthlyWithHolidayCapMinutes));
  if (overWithHoliday) {
    add(
      OvertimeAlertKind.withHolidayOver,
      "exceeded",
      `${month}の時間外と休日労働の合計が${hoursOf(withHolidayMinutes)}${otherNote(current)}で、月100時間未満の上限を超えました。`,
    );
  } else if (
    !withoutHolidayCaps &&
    withHolidayMinutes >= withHolidayWarningMinutes
  ) {
    add(
      OvertimeAlertKind.withHolidayNear,
      "warning",
      `${month}の時間外と休日労働の合計が${hoursOf(withHolidayMinutes)}${otherNote(current)}になり、月100時間未満の上限に近づいています。`,
    );
  }

  // 2から6か月の平均。AC-F05。運転の業務と、建設の災害の復旧と復興の業務には当てはめない
  const overAverage = driver
    ? undefined
    : averages.find((a) => a.over && !a.hasDisasterMonth);
  if (overAverage) {
    add(
      OvertimeAlertKind.averageOver,
      "exceeded",
      `${month}までの${overAverage.count}か月の、時間外と休日労働の平均が${hoursOf(overAverage.minutes)}で、80時間を超えました。`,
    );
  }

  return {
    month,
    monthlyMinutes,
    yearlyMinutes,
    withHolidayMinutes,
    maxAverageMinutes,
    monthsOverLimit,
    alerts,
  };
}

/**
 * 月末の法定外の見込みに使う値。要件 F-07
 * 出勤日は会社のカレンダーの出勤日。過ぎた出勤日は、今日より前の出勤日
 */
export type ForecastInput = Readonly<{
  /** 期間の出勤日の数 */
  totalWorkdays: number;
  /** 期間の出勤日のうち、今日より前の日の数 */
  elapsedWorkdays: number;
  /** 今日より前の日の法定外 */
  overtimeMinutes: number;
  /** フレックスの時だけ。今日より前の日の総労働（法定休日を除く）と、期間の総枠 */
  flex?: Readonly<{ workingMinutes: number; frameMinutes: number }> | undefined;
}>;

/**
 * 月末の法定外の見込み。今日までの分を過ぎた出勤日で割り、期間の出勤日を掛ける
 * フレックスは総労働を同じように伸ばし、総枠を超える分を見込みとする
 * 過ぎた出勤日が無い時は出さない（undefined）
 * 見込みの出し方はAIの判断。法令の定めは無く、知らせのための目安
 */
export function monthEndForecastOf(input: ForecastInput) {
  if (input.elapsedWorkdays <= 0 || input.totalWorkdays <= 0) return undefined;
  const extend = (minutes: number) =>
    Math.floor((minutes * input.totalWorkdays) / input.elapsedWorkdays);
  if (input.flex) {
    return Math.max(
      0,
      extend(input.flex.workingMinutes) - input.flex.frameMinutes,
    );
  }
  return extend(input.overtimeMinutes);
}

/**
 * 月末の見込みの予告。見込みが月の上限の予告の割合（初めは8割）に届く時に出す。AC-F15、AC-F16、AC-F33
 * 今の時間で上限を超えている時と、上限の予告の割合に届いていて見込みが上限の内の時は、今の時間の知らせで足りるので出さない
 */
export function forecastAlertOf(
  agreement: OvertimeAgreement,
  month: string,
  currentMinutes: number,
  forecastMinutes: number | undefined,
): OvertimeAlert | undefined {
  const limit = agreement.monthlyLimitMinutes;
  if (
    forecastMinutes === undefined ||
    forecastMinutes < limit * warningRatioOf(agreement)
  ) {
    return undefined;
  }
  if (currentMinutes > limit) return undefined;
  if (
    currentMinutes >= limit * warningRatioOf(agreement) &&
    forecastMinutes <= limit
  ) {
    return undefined;
  }
  return {
    kind: OvertimeAlertKind.monthlyForecast,
    level: "warning",
    message:
      forecastMinutes > limit
        ? `${month}の時間外は、今のペースだと月末に${hoursOf(forecastMinutes)}になる見込みで、月${hoursOf(limit)}の上限を超えそうです。`
        : `${month}の時間外は、今のペースだと月末に${hoursOf(forecastMinutes)}になる見込みで、月${hoursOf(limit)}の上限の${warningPercentLabel(agreement)}に届きます。`,
  };
}

/*
 * 長時間労働の知らせの根拠。2026-12-13 に確かめた
 * - 時間外と休日労働が月80時間を超えた人に、超えた時間を速やかに知らせる：労働安全衛生規則第52条の2第3項
 * - 超えた時間は、1か月の総労働時間から、その1か月の総暦日数を7で割って40時間を掛けた時間を引く：同条第1項と
 *   平成30年12月28日 基発1228第16号 https://www.mhlw.go.jp/content/000465070.pdf
 * - 管理監督者と裁量労働の人も、労働時間の状況を把握する：労働安全衛生法第66条の8の3
 * 法令と機能の対応表の L-40、L-41
 */
export const healthCheckThresholdMinutes = 80 * hour;

/**
 * 安衛則の計算による、週40時間を超えた時間
 * 働いた時間は締めの期間で数えるので、枠も締めの期間の日数で出す。締め日が無い時（月末締め）は暦月の日数。受け入れ基準 AC-F07
 * 総労働時間は、労働時間の状況として実際に働いた時間で数える。裁量労働の人もみなし時間ではない。受け入れ基準 AC-F18
 */
export function excessForHealthOf(
  m: MonthlyOvertime,
  closingDay?: number | undefined,
) {
  const days = daysOf(closingPeriodOf(m.month, closingDay));
  const worked = m.actualMinutes ?? m.workingMinutes;
  return Math.max(0, worked - Math.floor((40 * hour * days) / 7));
}
