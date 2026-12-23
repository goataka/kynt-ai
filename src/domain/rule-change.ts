/**
 * 会社のルールを変えた時の、理由と承認。要件 I-07、受け入れ基準 AC-I07
 * 監査ログの「理由」に残す。項目を足すと前の記録の印（I-06）の計算が変わるため、理由の欄にまとめる
 */

/** 会社のルールの変更に当たる監査ログの操作。36協定、締め日、給与向けのCSVの書き出しの決まり、2段の承認、勤務間インターバル、休日、休暇の種類、勤務形態 */
export const ruleChangeActions: ReadonlySet<string> = new Set([
  "overtimeAgreementChanged",
  "closingDayChanged",
  "payrollExportRuleChanged",
  "autoLogoutChanged",
  "twoStepApprovalChanged",
  "workSitesChanged",
  "hourlyAnnualLeaveChanged",
  "payrollLayoutChanged",
  "restIntervalChanged",
  "calendarChanged",
  "leaveTypesChanged",
  "workStyle.create",
  "workStyle.update",
]);

export const isRuleChange = (action: string) => ruleChangeActions.has(action);

/** 変更の理由と、社内の承認（決裁や労使協定の締結など）。どちらも書かなくてよい */
export type ChangeNote = Readonly<{
  reason?: string | undefined;
  approval?: string | undefined;
}>;

/** 監査ログの理由の欄に入れる文。どちらも空なら undefined */
export function changeNoteText(note: ChangeNote | undefined) {
  const reason = note?.reason?.trim() ?? "";
  const approval = note?.approval?.trim() ?? "";
  if (reason === "" && approval === "") return undefined;
  if (approval === "") return reason;
  if (reason === "") return `承認：${approval}`;
  return `${reason}（承認：${approval}）`;
}
