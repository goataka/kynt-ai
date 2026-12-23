import type { Weekday } from "./calendar";
import { SecondJobOrder, type SecondJob } from "./employee";
import { flexSettlementMonthsOf } from "./flex-settlement";
import { WorkStyleKind, isVariableKind, type WorkStyle } from "./work-style";

/**
 * 勤務表の時間ごとの数え方と根拠。勤務形態で数え方が変わる時間は、その人の勤務形態の数え方を出す
 * 計算は time-calculation.ts。ここは説明だけで、計算には使わない。要件 C-10、受け入れ基準 AC-C34〜AC-C36
 */
export type CalculationBasis = Readonly<{
  /** 勤務表の列や合計の名前 */
  item: string;
  /** 数え方。その人の勤務形態に合わせた言葉 */
  rule: string;
  /** 根拠の条文や通達。社内の決めのものは、そう書く */
  law: string;
  /** 法令と機能の対応表の行。無いものは空 */
  matrixIds: readonly string[];
}>;

export type BasisInput = Readonly<{
  style: WorkStyle;
  legalHolidayWeekday: Weekday;
  /** 集計期間の総枠の分。1か月単位の変形とフレックスで使う */
  frameMinutes: number;
  /** 副業・兼業の管理モデル。無い時は副業なし。要件 C-09 */
  secondJob?: SecondJob | undefined;
}>;

const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** 分を「177時間8分」の形にする。説明の文の中で使う */
const hoursText = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`;
};

const notCounted = (item: string, matrixIds: readonly string[]) => ({
  item,
  rule: "管理監督者は数えません。",
  law: "労働基準法第41条",
  matrixIds,
});

const scheduledExcessRules: Readonly<Partial<Record<WorkStyleKind, string>>> = {
  fixed:
    "所定を超え、1日8時間までの時間です。週40時間を超えて法定外にした分は入れません。",
  shift:
    "その日の勤務パターンの所定を超え、1日8時間までの時間です。週40時間を超えて法定外にした分は入れません。",
  variableMonthly:
    "その日の勤務パターンの所定を超え、1日8時間までの時間です。週や期間の基準を超えて法定外にした分は入れません。",
  variableYearly:
    "その日の勤務パターンの所定を超え、1日8時間までの時間です。週や対象期間の基準を超えて法定外にした分は入れません。",
};

function scheduledExcessOf(style: WorkStyle): CalculationBasis {
  const rule =
    scheduledExcessRules[style.kind] ??
    "この勤務形態では、所定外は数えません。";
  return {
    item: "所定外",
    rule,
    law: "社内の決め（就業規則）。法定の時間の中なので、労働基準法の割増はありません",
    matrixIds: [],
  };
}

function legalOvertimeOf(input: BasisInput): CalculationBasis {
  const { style, frameMinutes } = input;
  const item = "法定外";
  switch (style.kind) {
    case WorkStyleKind.manager:
      return notCounted(item, ["L-10"]);
    case WorkStyleKind.flex: {
      const months = flexSettlementMonthsOf(style);
      // 清算期間が1か月を超える時は、月ごとの週平均50時間と、期間の総枠で数える（第32条の3第2項）。AC-B30
      if (months > 1) {
        return {
          item,
          rule: `清算期間は${months}か月です。途中の月は、その月の労働時間が週平均50時間（週50時間×暦日数÷7）を超えた時間です。最後の月は、その月の週平均50時間を超えた時間に、期間の合計が期間の総枠（週40時間×期間の暦日数÷7）を超えた残りを足します。1日や1週では数えません。法定休日の時間は入れません。`,
          law: "労働基準法第32条の3第2項",
          matrixIds: ["L-08"],
        };
      }
      return {
        item,
        rule: `集計期間の労働時間の合計が、総枠の${hoursText(frameMinutes)}（週40時間×暦日数÷7）を超えた時間です。1日や1週では数えません。法定休日の時間は入れません。`,
        law: "労働基準法第32条の3",
        matrixIds: ["L-08"],
      };
    }
    case WorkStyleKind.variableMonthly:
      return {
        item,
        rule: `1日は8時間とその日の所定の長い方、1週は40時間とその週の所定の合計の長い方、期間は総枠の${hoursText(frameMinutes)}（週40時間×暦日数÷7）を超えた時間です。法定休日の時間は入れません。`,
        law: "労働基準法第32条の2、昭63.1.1 基発1号",
        matrixIds: ["L-13"],
      };
    case WorkStyleKind.variableYearly:
      // 対象期間の総枠は最後の月（退職した月）に数える。週は対象期間の中で月をまたいで数える。AC-C35、AC-B34
      return {
        item,
        rule: `1日は8時間とその日の所定の長い方、1週は40時間とその週の所定の合計の長い方です。週は対象期間（${style.variablePeriodMonths ?? 0}か月）の中で、月をまたいで数えます。対象期間の最後の月（途中で退職した人は退職した月）に、対象期間の労働が総枠（週40時間×対象期間の暦日数÷7）を超えた分を足します。法定休日の時間は入れません。`,
        law: "労働基準法第32条の4、第32条の4の2",
        matrixIds: ["L-13"],
      };
    case WorkStyleKind.discretionary:
      return {
        item,
        rule: `労働日は、働いた時間にかかわらずみなし時間の${hoursText(style.deemedMinutes)}を労働時間とし、1日8時間と週40時間（日曜から土曜）を超えた時間です。所定休日は働いた時間で数えます。`,
        law: "労働基準法第32条、第38条の3、第38条の4",
        matrixIds: ["L-01", "L-09"],
      };
    default:
      return {
        item,
        rule: "1日8時間と週40時間（日曜から土曜）を超えた時間です。法定休日の時間は入れません。",
        law: "労働基準法第32条、昭63.1.1 基発1号（週は日曜から）",
        matrixIds: ["L-01"],
      };
  }
}

/** 承認された振替は、振り替えた後の区分で数える（personalDayTypeFor）。D-09、AC-D23 */
const transferNote =
  "振替が承認された日は、振り替えた後の区分で数えます。休みにした日が元の休日の区分になり、元の休日は出勤日になります。";

function legalHolidayOf(input: BasisInput): CalculationBasis {
  const item = "法定休日";
  if (input.style.kind === WorkStyleKind.manager)
    return notCounted(item, ["L-10"]);
  const weekday = weekdayNames[input.legalHolidayWeekday];
  return {
    item,
    rule: `その人の法定休日（毎週${weekday}曜日）の0時から24時に働いた時間です。日をまたいだ勤務は、暦日で分けます。${transferNote}`,
    law: "労働基準法第35条、昭23.4.5 基発535号",
    matrixIds: ["L-03", "L-16"],
  };
}

function scheduledHolidayOf(style: WorkStyle): CalculationBasis {
  const item = "所定休日";
  if (style.kind === WorkStyleKind.manager) return notCounted(item, ["L-10"]);
  // 変形労働時間制は、勤務パターンの割り当ての無い日が所定休日になる（personalDayTypeFor）
  const scheduledHolidayDays = isVariableKind(style.kind)
    ? "法定休日ではなく、勤務パターンの割り当ての無い日"
    : "法定休日ではない、その人の休日の曜日（人ごとの休日の曜日が無い人は会社の休日の曜日）の日";
  return {
    item,
    rule: `${scheduledHolidayDays}の0時から24時に働いた時間です。週40時間や法定外の数に入ります。${transferNote}`,
    law: "社内の決め（就業規則）。法定外になった分は労働基準法第32条",
    matrixIds: ["L-01", "L-16"],
  };
}

function overSixtyOf(style: WorkStyle): CalculationBasis {
  const item = "うち60時間超";
  if (style.kind === WorkStyleKind.manager) return notCounted(item, ["L-10"]);
  return {
    item,
    rule: "法定外のうち、月の合計が60時間を超えた時間です。法定休日の時間は入れません。",
    law: "労働基準法第37条第1項ただし書（中小企業も2023年4月1日から）",
    matrixIds: ["L-06"],
  };
}

function breakOf(style: WorkStyle): CalculationBasis {
  const rule =
    style.kind === WorkStyleKind.manager
      ? "休憩を取った時間です。管理監督者は休憩の規定から外れるので、足りなくても印を出しません。"
      : "休憩を取った時間です。働いた時間が6時間を超えて45分、8時間を超えて1時間に足りない日は、状態に印を出します。";
  return {
    item: "休憩",
    rule,
    law:
      style.kind === WorkStyleKind.manager
        ? "労働基準法第34条、第41条"
        : "労働基準法第34条",
    matrixIds:
      style.kind === WorkStyleKind.manager ? ["L-02", "L-10"] : ["L-02"],
  };
}

/** 副業・兼業の人の、法定外の数え方。管理モデルの先か後かで変わる。L-56、AC-C36 */
function secondJobOf(secondJob: SecondJob): CalculationBasis {
  const rule =
    secondJob.order === SecondJobOrder.first
      ? "自社が先に契約した副業・兼業の人です。自社の法定外だけを法定外として数え、相手の会社の時間は足しません。"
      : "自社が後から契約した副業・兼業の人です。法定休日の時間を除いた、自社で働いた時間をすべて法定外として数えます。";
  return {
    item: "副業・兼業との通算",
    rule: `${rule}副業を始めた日から終えた日までと重なる締めの期間に当てはめます。`,
    law: "労働基準法第38条第1項、副業・兼業の場合の労働時間の通算の管理モデル",
    matrixIds: ["L-56"],
  };
}

/** 勤務表の時間ごとの数え方と根拠。勤務表の列と合計の順 */
export function calculationBasisOf(
  input: BasisInput,
): readonly CalculationBasis[] {
  const { style } = input;
  return [
    {
      item: "実労働",
      rule: "出勤から退勤までから休憩を引いた時間を、1分単位で数えます。日ごとにも月の合計でも、切り捨てや丸めはしません。",
      law: "労働時間の適正な把握のためのガイドライン、昭63.3.14 基発150号",
      matrixIds: ["L-23", "L-30"],
    },
    breakOf(style),
    scheduledExcessOf(style),
    legalOvertimeOf(input),
    overSixtyOf(style),
    {
      item: "深夜",
      rule: "午後10時から午前5時に働いた時間です。管理監督者も数えます。",
      law: "労働基準法第37条第4項",
      matrixIds: ["L-07"],
    },
    legalHolidayOf(input),
    scheduledHolidayOf(style),
    ...(input.secondJob ? [secondJobOf(input.secondJob)] : []),
  ];
}
