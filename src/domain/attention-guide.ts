import { unrecordedLabel, workedRestLabel } from "./attendance-flags";
import { restShortageLabel } from "./rest-interval";
import { pcGapLabel } from "./pc-log";
import { driverBindingLabel, driverRestLabel } from "./driver-hours";

/**
 * 勤務表の「要確認」の印ごとの、何が起きたかと、本人と上長・人事がすること。要件 K-27、受け入れ基準 AC-K61
 * 利用者：勤務表を見る本人、上長、人事・労務。要確認の日が多い時に、どれから何をすればよいかが分からない（U-13、U-05）
 * 出どころ：検証の役（Muse）の 0.4.0 の評価「要確認の多さと対処の分からなさ」（2026-12-22）
 */
export type AttentionGuide = Readonly<{
  /** 印の名前。勤務表の状態の欄の言葉と同じ */
  label: string;
  /** 何が起きたか */
  what: string;
  /** 本人がすること */
  self: string;
  /** 上長と人事・労務がすること */
  manager: string;
}>;

const guides: readonly (AttentionGuide & {
  matches: (flag: string) => boolean;
})[] = [
  {
    label: unrecordedLabel,
    matches: (flag) => flag === unrecordedLabel,
    what: "出勤日に、打刻も休暇もありません。",
    self: "働いた日なら、申請のタブの「打刻修正」で出勤と退勤を足します。休んだ日なら、休暇を申請します。",
    manager:
      "欠勤とするかは会社の決まりで決めます。本人に、働いたか休んだかを確かめてください。",
  },
  {
    label: workedRestLabel,
    matches: (flag) => flag === workedRestLabel,
    what: "承認された休暇か代休で、休むはずの時間に働いています。1日の休みは、その日に働いた時と、前の日の勤務が0時を過ぎて続いた時です。半休は、休むはずの時間の半分より多く、時間単位は、休むはずの時間に1時間以上（1時間の休みは30分より多く）働いた時です。休んだことにならないのに、残りが減っています。",
    self: "打刻の誤りなら打刻修正で直します。働いた時は、上長に伝えます。",
    manager:
      "働いたことを本人に確かめます。人事・労務は、休めていない分を除いて残りと年5日を数え、足りなければ別の日に取ってもらいます（労働基準法第39条第7項）。",
  },
  {
    label: "打刻漏れ",
    matches: (flag) => flag === "打刻漏れ",
    what: "出勤の後の退勤の打刻がありません。",
    self: "申請のタブの「打刻修正」で、退勤の時刻を足します。",
    manager: "本人に打刻修正を申請してもらい、承認します。",
  },
  {
    label: "休憩不足",
    matches: (flag) => flag === "休憩不足",
    what: "6時間を超えて働く日は45分、8時間を超える日は60分の休憩が要ります（労働基準法第34条）。",
    self: "休憩の打刻を忘れた時は、打刻修正で休憩を足します。休憩の始まりと終わりは1つの申請で直せて、承認されると要確認は消えます。休憩を取れなかった時は、上長に伝えます。",
    manager: "休憩を取れる段取りにし、続く時は仕事の量を見直します。",
  },
  {
    label: restShortageLabel,
    matches: (flag) => flag === restShortageLabel,
    what: "前の勤務の退勤から、この日の出勤までの休息が、会社で決めた勤務間インターバルの時間に足りません（労働時間等設定改善法第2条の努力義務）。",
    self: "打刻の誤りなら打刻修正で直します。遅くまで働いた次の日に早く出た時は、上長に伝えます。",
    manager: "続く時は、始業を遅らせるなど、休息を取れる段取りにします。",
  },
  {
    label: driverBindingLabel,
    matches: (flag) => flag === driverBindingLabel,
    what: "トラックの運転者の、出勤から退勤までの拘束時間（休憩を含む）が15時間を超えています。改善基準告示の1日の上限は15時間で、基本は13時間です。",
    self: "打刻の誤りなら打刻修正で直します。長い運行が続く時は、上長に伝えます。",
    manager:
      "運行の組み方を見直し、拘束時間が13時間に収まるようにします。長距離の特例に当たる運行かも確かめます。",
  },
  {
    label: driverRestLabel,
    matches: (flag) => flag === driverRestLabel,
    what: "トラックの運転者の、前の退勤からこの日の出勤までの休息期間が9時間に足りません。改善基準告示では、継続11時間以上を基本とし、9時間を下回れません。",
    self: "打刻の誤りなら打刻修正で直します。休息を取れなかった時は、上長に伝えます。",
    manager:
      "次の運行の始まりを遅らせるなど、休息期間を取れる段取りにします。分割休息や2人乗務の特例に当たるかも確かめます。",
  },
  {
    label: pcGapLabel,
    matches: (flag) => flag.startsWith(pcGapLabel),
    what: "パソコンのログオンより出勤が、またはログオフより退勤が30分以上離れています。打刻の外で働いた時間があるかもしれません（労働時間の適正な把握のためのガイドライン）。",
    self: "打刻の前や後に働いた時は、打刻修正で直すか、残業を申請します。私用でパソコンを使った時は、上長にそう伝えます。",
    manager: "本人に実態を確かめ、働いた時間なら打刻と申請を直してもらいます。",
  },
  {
    label: "長時間",
    matches: (flag) => flag === "長時間",
    what: "1日の実労働が16時間を超えました。",
    self: "打刻の誤りなら打刻修正で直します。本当に働いた時は、上長に伝え、次の日は休息を取ります。",
    manager: "打刻が正しいかと、健康の具合を本人に確かめます。",
  },
  {
    label: "申請なし",
    matches: (flag) => flag.endsWith("の申請なし"),
    what: "残業や休日出勤をしましたが、申請がありません。",
    self: "申請のタブで、残業か休日出勤を後から申請します。",
    manager:
      "本人に申請してもらい、承認します。事前に申請する決まりなら、本人に伝えます。",
  },
  {
    label: "申請との違い",
    matches: (flag) => flag.startsWith("申請より"),
    what: "申請した時間と、働いた時間が30分以上違います。",
    self: "予定と違った理由を、上長に伝えます。",
    manager: "実際の時間を確かめ、続く時は申請の出し方を本人と決めます。",
  },
  {
    label: "18歳未満の労働",
    matches: (flag) => flag.startsWith("18歳未満の"),
    what: "18歳未満の人の時間外、休日労働、深夜の労働です。法令でさせられません（労働基準法第60条、第61条）。",
    self: "上長に伝えます。",
    manager:
      "勤務を見直し、18歳未満の人に時間外、休日、22時から5時の仕事をさせないようにします。",
  },
];

/**
 * その月の要確認の印を、種類ごとの日数と対処にまとめる。勤務表の並びと同じ順で、印の無い種類は入れない
 */
export function attentionGuidesOf(
  attentionByDate: ReadonlyMap<string, readonly string[]>,
): (AttentionGuide & { days: number })[] {
  const flags = [...attentionByDate.values()];
  return guides
    .map(({ matches, ...guide }) => ({
      ...guide,
      days: flags.filter((day) => day.some(matches)).length,
    }))
    .filter(({ days }) => days > 0);
}

/**
 * 要確認の印から、直すための申請の種類と打刻の種類を決める。勤務表の行から申請の欄へ直接進むのに使う（PURE の P-6、AC-K73）
 * 打刻を足せば消える印と、申請を出せば消える印だけに付ける。働き方を見直す印（休息不足、長時間など）には付けない
 */
export type AttentionRequest = Readonly<{
  kind: "punchCorrection" | "overtime" | "holidayWork";
  punchKind?: "clockIn" | "clockOut" | "breakStart" | undefined;
}>;

export function attentionRequestOf(flag: string): AttentionRequest | undefined {
  if (flag === unrecordedLabel)
    return { kind: "punchCorrection", punchKind: "clockIn" };
  if (flag === "打刻漏れ")
    return { kind: "punchCorrection", punchKind: "clockOut" };
  if (flag === "休憩不足")
    return { kind: "punchCorrection", punchKind: "breakStart" };
  if (flag.startsWith("休日出勤の申請なし")) return { kind: "holidayWork" };
  if (flag.endsWith("の申請なし") || flag.startsWith("申請より"))
    return { kind: "overtime" };
  return undefined;
}
