import type { EmployeeId } from "./employee";

/**
 * 裁量労働の人の健康・福祉確保措置の種類。労使協定や決議で決める措置の選択肢
 * 労働基準法第38条の3第1項第4号、第38条の4第1項第4号と、厚生労働省の指針（令和6年4月の改正）の例による
 * 実施状況の記録の保存は、労働基準法施行規則第24条の2の2の2、第24条の2の3の2、第71条
 * 要件 C-13、法令と機能の対応表 L-63
 */
export const HealthMeasureKind = {
  restInterval: "restInterval",
  nightWorkLimit: "nightWorkLimit",
  workingHourLimit: "workingHourLimit",
  leaveUse: "leaveUse",
  doctorInterview: "doctorInterview",
  compensatoryLeave: "compensatoryLeave",
  healthCheck: "healthCheck",
  consultation: "consultation",
  reassignment: "reassignment",
  occupationalAdvice: "occupationalAdvice",
  other: "other",
} as const;

export type HealthMeasureKind =
  (typeof HealthMeasureKind)[keyof typeof HealthMeasureKind];

export const healthMeasureKindLabels: Readonly<
  Record<HealthMeasureKind, string>
> = {
  restInterval: "勤務間インターバルの確保",
  nightWorkLimit: "深夜労働の回数の制限",
  workingHourLimit: "労働時間の上限の措置",
  leaveUse: "年次有給休暇のまとまった取得の促進",
  doctorInterview: "医師の面接指導",
  compensatoryLeave: "代償休日か特別な休暇の付与",
  healthCheck: "健康診断",
  consultation: "心とからだの相談窓口",
  reassignment: "適切な部署への配置転換",
  occupationalAdvice: "産業医などの助言、指導、保健指導",
  other: "協定や決議で決めたほかの措置",
};

export const isHealthMeasureKind = (
  value: string,
): value is HealthMeasureKind => Object.hasOwn(healthMeasureKindLabels, value);

/** 補足の長さの上限。措置の中身を短く書くためのもの */
export const maxHealthMeasureDetailLength = 60;

/**
 * 健康・福祉確保措置を行った記録。人、日、措置の種類だけを持つ
 * 補足には、いつからいつまでの休暇かなど措置の中身だけを書き、病名などの心身の状態は書かない
 * 記録は、協定や決議の有効期間中とその後5年（当分の間は3年）保存する。消さない
 */
export type HealthMeasureRecord = Readonly<{
  id: string;
  employeeId: EmployeeId;
  /** 措置を行った日。YYYY-MM-DD */
  date: string;
  kind: HealthMeasureKind;
  detail?: string | undefined;
  recordedById: EmployeeId;
  /** 記録した日。YYYY-MM-DD */
  recordedOn: string;
}>;
