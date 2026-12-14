/**
 * 年末の実証版で扱わない法令の項目。法令の対応表で「後に回す」としたもの
 * 画面と文書で範囲の外と示す。docs/compliance/legal-matrix.md
 */
export type OutOfScopeItem = Readonly<{
  /** 法令の対応表の番号 */
  id: string;
  /** 根拠の条文 */
  law: string;
  /** 画面に出す説明 */
  text: string;
}>;

export const outOfScopeItems: readonly OutOfScopeItem[] = [
  {
    id: "L-13",
    law: "労働基準法第32条の2、第32条の4",
    text: "1年単位の変形労働時間制は、実証版の範囲の外です。1か月単位の変形労働時間制の、週44時間の特例、妊産婦が請求した時と年少者の扱い、期間の途中の入社と退職の清算も範囲の外です。",
  },
  {
    id: "L-14",
    law: "労働基準法第39条第4項",
    text: "時間単位の年次有給休暇は、実証版の範囲の外です。",
  },
  {
    id: "L-16",
    law: "労働基準法第35条",
    text: "振替休日は、毎週1回の休日を残す形だけ受け付けます。4週4日の休日（変形休日制）の会社の振替と、半日の振替と代休は、実証版の範囲の外です。",
  },
  {
    id: "L-24",
    law: "労働基準法第107条",
    text: "労働者名簿は、実証版では作りません。会社で別に作ってください。入社日と退職日は名簿と同じ日にしてください。",
  },
  {
    id: "L-42",
    law: "労働安全衛生法第66条の8",
    text: "月80時間を超えて疲労がある人の申出による医師の面接指導は、実証版の範囲の外です。勤怠では時間の一覧を出すまでです。",
  },
  {
    id: "L-51",
    law: "育児・介護休業法",
    text: "子の看護等休暇、介護休暇、所定外労働の制限などの育児と介護の制度は、子の年齢など家族の情報が要るため、実証版の範囲の外です。",
  },
];

export function outOfScopeItemOf(id: string) {
  const item = outOfScopeItems.find((i) => i.id === id);
  if (!item) throw new Error(`範囲の外の項目 ${id} はありません。`);
  return item;
}
