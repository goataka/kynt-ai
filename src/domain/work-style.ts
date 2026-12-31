import { inputProblem, type InputProblem } from "./input-problem";

export const WorkStyleKind = {
  fixed: "fixed",
  shift: "shift",
  flex: "flex",
  discretionary: "discretionary",
  manager: "manager",
  variableMonthly: "variableMonthly",
  variableYearly: "variableYearly",
} as const;

export type WorkStyleKind = (typeof WorkStyleKind)[keyof typeof WorkStyleKind];

export const workStyleKindLabels: Readonly<Record<WorkStyleKind, string>> = {
  fixed: "固定時間",
  shift: "シフト",
  flex: "フレックス",
  discretionary: "裁量労働",
  manager: "管理監督者",
  variableMonthly: "1か月単位の変形",
  variableYearly: "1年単位の変形",
};

/** 変形労働時間制の種類。1か月単位と1年単位。要件 B-07、B-08 */
export const isVariableKind = (kind: WorkStyleKind) =>
  kind === WorkStyleKind.variableMonthly ||
  kind === WorkStyleKind.variableYearly;

/** 勤務パターンを日ごとに割り当てる種類。シフトと変形労働時間制。要件 B-02、B-07、B-08 */
export const usesPatterns = (kind: WorkStyleKind) =>
  kind === WorkStyleKind.shift || isVariableKind(kind);

/** 所定の終業が、次の日の0時を過ぎるか。22:00から07:00 は過ぎ、13:00から00:00 は過ぎない。始業と終業の無い勤務形態は、過ぎないとする */
export const endsAfterMidnight = ({
  startTime,
  endTime,
}: Pick<WorkStyle, "startTime" | "endTime">) =>
  startTime !== undefined &&
  endTime !== undefined &&
  endTime !== "00:00" &&
  endTime <= startTime;

/**
 * 始業と終業を会社が決める種類。固定時間と、勤務パターンを割り当てるシフトと変形労働時間制
 * フレックス、裁量労働、管理監督者は、本人が時刻を決める。遅刻、早退と、申請した時間との違いを見る所で使う（D-103）
 */
export const hasSetHours = (kind: WorkStyleKind) => setHoursKinds[kind];

/** 種類を足した時に決め忘れると、型の確かめで落ちる */
const setHoursKinds: Readonly<Record<WorkStyleKind, boolean>> = {
  fixed: true,
  shift: true,
  variableMonthly: true,
  variableYearly: true,
  flex: false,
  discretionary: false,
  manager: false,
};

/**
 * 1か月単位の変形の勤務パターンの所定の上限。16時間
 * 法令に1日の上限の数値は無い。入力の誤りを防ぐため、長時間の印に合わせた製品の決め。要件 B-07
 */
export const variablePatternMaxMinutes = 16 * 60;

/** 1年単位の変形の勤務パターンの所定の上限。10時間。労働基準法施行規則第12条の4第4項 */
export const yearlyPatternMaxMinutes = 10 * 60;

/** 1年単位の変形の対象期間の月数。1か月を超え1年以内。労働基準法第32条の4第1項第2号 */
export const minVariablePeriodMonths = 2;
export const maxVariablePeriodMonths = 12;

export type WorkStyle = Readonly<{
  id: string;
  name: string;
  kind: WorkStyleKind;
  /** 1日の所定労働時間の分。短時間勤務は固定時間でこれを短くする */
  scheduledMinutes: number;
  /** 裁量労働のみなし時間の分。ほかの勤務形態では使わない */
  deemedMinutes: number;
  /** 固定時間の始業と終業（HH:mm）と休憩の分。要件 B-01。計算には使わず、所定と合うかを確かめる */
  startTime?: string | undefined;
  endTime?: string | undefined;
  breakMinutes?: number | undefined;
  /** シフトの勤務パターン。日ごとに割り当てる。要件 B-02、受け入れ基準 AC-B05 */
  patterns?: readonly ShiftPattern[] | undefined;
  /** フレックスのコアタイム（HH:mm）。無くてもよい。要件 B-03、受け入れ基準 AC-B06 */
  coreStartTime?: string | undefined;
  coreEndTime?: string | undefined;
  /**
   * 週の所定労働日数。年次有給休暇の比例付与に使う。要件 E-07、受け入れ基準 AC-E18
   * 無い時は週5日として読む。前の版で保存した勤務形態は週5日になり、付与は変わらない
   */
  weeklyWorkDays?: number | undefined;
  /**
   * フレックスの清算期間の月数。1から3。無い時は1か月。要件 B-08、受け入れ基準 AC-B29
   * 1か月を超える時は、労使協定を労働基準監督署に届け出る（第32条の3第4項）
   */
  flexSettlementMonths?: number | undefined;
  /** 清算期間の起算の月（YYYY-MM）。清算期間が1か月を超える時に使う */
  flexSettlementStartMonth?: string | undefined;
  /**
   * 1年単位の変形の対象期間の月数。2から12。要件 B-08、受け入れ基準 AC-B32
   * 労使協定を労働基準監督署に届け出る（第32条の4第4項）
   */
  variablePeriodMonths?: number | undefined;
  /** 対象期間の起算の月（YYYY-MM） */
  variablePeriodStartMonth?: string | undefined;
}>;

/** 週の所定労働日数が無い勤務形態の日数 */
export const defaultWeeklyWorkDays = 5;

/** 勤務形態の週の所定労働日数 */
export const weeklyWorkDaysOf = (style: WorkStyle) =>
  style.weeklyWorkDays ?? defaultWeeklyWorkDays;

/** 週の所定労働時間の分。1日の所定労働時間に週の所定労働日数を掛ける */
export const weeklyScheduledMinutesOf = (style: WorkStyle) =>
  style.scheduledMinutes * weeklyWorkDaysOf(style);

/**
 * シフトの勤務パターン。終業が始業より前なら翌日の終業とする（夜勤）
 * 所定労働時間は、始業から終業までから休憩を引いた時間
 */
export type ShiftPattern = Readonly<{
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
}>;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** 始業から終業までの分。終業が始業と同じか前なら、翌日の終業とする */
export function overnightSpanOf(startTime: string, endTime: string) {
  const span = minutesOf(endTime) - minutesOf(startTime);
  return span > 0 ? span : span + 24 * 60;
}

/** 勤務パターンの所定労働時間の分 */
export const patternScheduledMinutesOf = (pattern: ShiftPattern) =>
  overnightSpanOf(pattern.startTime, pattern.endTime) - pattern.breakMinutes;

/** 1日の法定労働時間。労働基準法第32条第2項 */
export const legalDailyMinutes = 8 * 60;

/** 勤務パターンの所定の上限。1か月単位の変形は16時間、1年単位の変形は10時間、シフトは8時間 */
export function patternMaxMinutesOf(kind: WorkStyleKind) {
  if (kind === WorkStyleKind.variableMonthly) return variablePatternMaxMinutes;
  if (kind === WorkStyleKind.variableYearly) return yearlyPatternMaxMinutes;
  return legalDailyMinutes;
}

/** 休憩の下限。6時間を超えると45分、8時間を超えると60分。労働基準法第34条（L-02） */
export function minimumBreakMinutesFor(workMinutes: number) {
  if (workMinutes > 8 * 60) return 60;
  if (workMinutes > 6 * 60) return 45;
  return 0;
}

/**
 * 勤務形態を登録する前に確かめる。要件 B-01 から B-06
 * 所定労働時間は1日8時間まで（第32条、L-01）。1か月単位の変形は、日ごとの勤務パターンで8時間を超える所定を決める（B-07）
 * 裁量労働のみなし時間は24時間まで。8時間を超える分は時間外として数える
 * 問題ごとに、関わる入力の項目を返す（AC-K11）。勤務パターンの項目は patterns.番号.項目
 */
export function workStyleProblemsOf(style: WorkStyle): InputProblem[] {
  const problems: InputProblem[] = [];
  if (style.name.trim() === "") {
    problems.push(inputProblem("名前を入れてください。", "name"));
  }
  if (
    !Number.isInteger(style.scheduledMinutes) ||
    style.scheduledMinutes <= 0 ||
    style.scheduledMinutes > legalDailyMinutes
  ) {
    problems.push(
      inputProblem(
        "1日の所定労働時間は1分から8時間までにしてください（労働基準法第32条）。",
        "scheduledMinutes",
      ),
    );
  }
  if (style.kind === "flex") problems.push(...flexSettlementProblemsOf(style));
  if (style.kind === WorkStyleKind.variableYearly) {
    problems.push(...variablePeriodProblemsOf(style));
  }
  if (
    style.kind === "discretionary" &&
    (!Number.isInteger(style.deemedMinutes) ||
      style.deemedMinutes <= 0 ||
      style.deemedMinutes > 24 * 60)
  ) {
    problems.push(
      inputProblem(
        "裁量労働のみなし時間は1分から24時間までにしてください。",
        "deemedMinutes",
      ),
    );
  }
  const weeklyDays = weeklyWorkDaysOf(style);
  if (!Number.isInteger(weeklyDays) || weeklyDays < 1 || weeklyDays > 7) {
    problems.push(
      inputProblem(
        "週の所定労働日数は1日から7日までにしてください。",
        "weeklyWorkDays",
      ),
    );
  }
  problems.push(...patternProblemsOf(style), ...coreTimeProblemsOf(style));
  const { startTime, endTime, breakMinutes = 0 } = style;
  if (startTime === undefined && endTime === undefined) return problems;
  if (
    startTime === undefined ||
    endTime === undefined ||
    !timePattern.test(startTime) ||
    !timePattern.test(endTime)
  ) {
    problems.push(
      inputProblem(
        "始業と終業は両方を時:分で入れてください。",
        ...notTimes({ startTime, endTime }),
      ),
    );
    return problems;
  }
  const span = minutesOf(endTime) - minutesOf(startTime);
  const work = span - breakMinutes;
  if (span <= 0) {
    problems.push(
      inputProblem("終業は始業より後にしてください。", "startTime", "endTime"),
    );
  }
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0) {
    problems.push(
      inputProblem("休憩は0分以上にしてください。", "breakMinutes"),
    );
  } else if (span > 0 && work !== style.scheduledMinutes) {
    problems.push(
      inputProblem(
        `始業から終業までから休憩を引いた${work}分が、所定労働時間の${style.scheduledMinutes}分と合いません。`,
        "startTime",
        "endTime",
        "breakMinutes",
        "scheduledMinutes",
      ),
    );
  }
  if (span > 0 && breakMinutes < minimumBreakMinutesFor(work)) {
    problems.push(
      inputProblem(
        `${work}分働く日は、休憩を${minimumBreakMinutesFor(work)}分以上にしてください（労働基準法第34条）。`,
        "breakMinutes",
      ),
    );
  }
  return problems;
}

/** 時:分になっていない時刻の項目の名前 */
function notTimes(times: Readonly<Record<string, string | undefined>>) {
  return Object.entries(times)
    .filter(([, time]) => time === undefined || !timePattern.test(time))
    .map(([field]) => field);
}

/** 勤務パターンの入力の項目の名前 */
export const patternFieldOf = (
  patternId: string,
  field: keyof Omit<ShiftPattern, "id">,
) => `patterns.${patternId}.${field}`;

function patternProblemsOf(style: WorkStyle): InputProblem[] {
  const patterns = style.patterns ?? [];
  if (patterns.length === 0) return [];
  if (!usesPatterns(style.kind)) {
    return [
      inputProblem(
        "勤務パターンは、シフトと変形労働時間制の勤務形態だけで使えます。",
        "kind",
      ),
    ];
  }
  const maxMinutes = patternMaxMinutesOf(style.kind);
  const problems: InputProblem[] = [];
  const names = patterns.map(({ name }) => name.trim());
  const ids = patterns.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) {
    // 番号は画面で入れないため、欄は無い
    problems.push(inputProblem("勤務パターンの番号が重なっています。"));
  }
  // 空の名前と、重なる名前の全てに印を付ける
  const badNames = patterns.filter((_, index) => {
    const name = names[index];
    return name === "" || names.filter((other) => other === name).length > 1;
  });
  if (badNames.length > 0) {
    problems.push(
      inputProblem(
        "勤務パターンには、重ならない名前を付けてください。",
        ...badNames.map(({ id }) => patternFieldOf(id, "name")),
      ),
    );
  }
  patterns.forEach((pattern) => {
    const label = pattern.name.trim() || pattern.id;
    const field = (name: keyof Omit<ShiftPattern, "id">) =>
      patternFieldOf(pattern.id, name);
    if (
      !timePattern.test(pattern.startTime) ||
      !timePattern.test(pattern.endTime)
    ) {
      problems.push(
        inputProblem(
          `勤務パターン「${label}」の始業と終業を時:分で入れてください。`,
          ...notTimes({
            [field("startTime")]: pattern.startTime,
            [field("endTime")]: pattern.endTime,
          }),
        ),
      );
      return;
    }
    if (!Number.isInteger(pattern.breakMinutes) || pattern.breakMinutes < 0) {
      problems.push(
        inputProblem(
          `勤務パターン「${label}」の休憩は0分以上にしてください。`,
          field("breakMinutes"),
        ),
      );
      return;
    }
    const work = patternScheduledMinutesOf(pattern);
    if (work <= 0 || work > maxMinutes) {
      problems.push(
        inputProblem(
          style.kind === WorkStyleKind.variableMonthly
            ? `勤務パターン「${label}」の労働時間（${work}分）は、1分から16時間までにしてください。`
            : style.kind === WorkStyleKind.variableYearly
              ? `勤務パターン「${label}」の労働時間（${work}分）は、1分から10時間までにしてください（労働基準法施行規則第12条の4）。`
              : `勤務パターン「${label}」の労働時間（${work}分）は、1分から8時間までにしてください（労働基準法第32条）。`,
          field("startTime"),
          field("endTime"),
          field("breakMinutes"),
        ),
      );
    }
    if (pattern.breakMinutes < minimumBreakMinutesFor(work)) {
      problems.push(
        inputProblem(
          `勤務パターン「${label}」は${work}分働くので、休憩を${minimumBreakMinutesFor(work)}分以上にしてください（労働基準法第34条）。`,
          field("breakMinutes"),
        ),
      );
    }
  });
  return problems;
}

function coreTimeProblemsOf(style: WorkStyle): InputProblem[] {
  const { coreStartTime: start, coreEndTime: end } = style;
  if (start === undefined && end === undefined) return [];
  if (style.kind !== "flex") {
    return [
      inputProblem(
        "コアタイムは、フレックスの勤務形態だけで使えます。",
        "kind",
      ),
    ];
  }
  if (
    start === undefined ||
    end === undefined ||
    !timePattern.test(start) ||
    !timePattern.test(end)
  ) {
    return [
      inputProblem(
        "コアタイムは、始まりと終わりの両方を時:分で入れてください。",
        ...notTimes({ coreStartTime: start, coreEndTime: end }),
      ),
    ];
  }
  return minutesOf(end) > minutesOf(start)
    ? []
    : [
        inputProblem(
          "コアタイムの終わりは、始まりより後にしてください。",
          "coreStartTime",
          "coreEndTime",
        ),
      ];
}

/** 空で始めた時のシフトの勤務パターン。どれも休憩60分の8時間 */
export const defaultShiftPatterns: readonly ShiftPattern[] = [
  {
    id: "P1",
    name: "早番",
    startTime: "07:00",
    endTime: "16:00",
    breakMinutes: 60,
  },
  {
    id: "P2",
    name: "遅番",
    startTime: "13:00",
    endTime: "22:00",
    breakMinutes: 60,
  },
  {
    id: "P3",
    name: "夜勤",
    startTime: "22:00",
    endTime: "07:00",
    breakMinutes: 60,
  },
];

/**
 * 空で始めた時に入れておく勤務形態。要件 B-01 から B-06
 * 多くの中小企業で使う形を1つずつ。所定は1日8時間、短時間は6時間、裁量労働のみなしは8時間
 */
export const defaultWorkStyles: readonly WorkStyle[] = [
  {
    id: "W01",
    name: "固定時間",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  },
  {
    id: "W02",
    name: "短時間",
    kind: "fixed",
    scheduledMinutes: 360,
    deemedMinutes: 0,
    startTime: "10:00",
    endTime: "17:00",
    breakMinutes: 60,
  },
  {
    id: "W03",
    name: "フレックス",
    kind: "flex",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W04",
    name: "裁量労働",
    kind: "discretionary",
    scheduledMinutes: 480,
    deemedMinutes: 480,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  },
  {
    id: "W05",
    name: "管理監督者",
    kind: "manager",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  },
  {
    id: "W06",
    name: "シフト",
    kind: "shift",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    patterns: defaultShiftPatterns,
  },
];

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

/** フレックスの清算期間。1か月から3か月（第32条の3第1項第2号）。1か月を超える時は起算の月が要る */
function flexSettlementProblemsOf(style: WorkStyle): InputProblem[] {
  const months = style.flexSettlementMonths ?? 1;
  if (!Number.isInteger(months) || months < 1 || months > 3) {
    return [
      inputProblem(
        "清算期間は1か月から3か月にしてください（労働基準法第32条の3）。",
        "flexSettlementMonths",
      ),
    ];
  }
  if (months === 1) return [];
  const start = style.flexSettlementStartMonth ?? "";
  return monthPattern.test(start)
    ? []
    : [
        inputProblem(
          "清算期間が1か月を超える時は、起算の月を入れてください。",
          "flexSettlementStartMonth",
        ),
      ];
}

/** 1年単位の変形の対象期間。2か月から12か月（第32条の4第1項第2号）。起算の月が要る */
function variablePeriodProblemsOf(style: WorkStyle): InputProblem[] {
  const months = style.variablePeriodMonths;
  const problems: InputProblem[] = [];
  if (
    months === undefined ||
    !Number.isInteger(months) ||
    months < minVariablePeriodMonths ||
    months > maxVariablePeriodMonths
  ) {
    problems.push(
      inputProblem(
        "対象期間は2か月から12か月にしてください（労働基準法第32条の4）。",
        "variablePeriodMonths",
      ),
    );
  }
  if (!monthPattern.test(style.variablePeriodStartMonth ?? "")) {
    problems.push(
      inputProblem(
        "対象期間の起算の月を入れてください。",
        "variablePeriodStartMonth",
      ),
    );
  }
  return problems;
}
