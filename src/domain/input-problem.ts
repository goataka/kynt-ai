/**
 * 登録の前に確かめて見つけた、入力の問題。要件 K-05、受け入れ基準 AC-K11
 * fields は、問題のある入力の項目の名前。複数の欄に関わる問題は全てを持つ。欄に結び付かない問題は空
 * 画面は、これらの欄に誤りの印を付ける
 */
export type InputProblem = Readonly<{
  message: string;
  fields: readonly string[];
}>;

export const inputProblem = (
  message: string,
  ...fields: string[]
): InputProblem => ({ message, fields });
