import type { EmployeeId } from "./employee";
import type { Role } from "./role";

/**
 * 誰が、いつ、何をしたかの記録。追記のみで、変更も削除もしない。要件 I-01、I-02
 * actorRoles、before、after、reason は後から足したので、前の記録には無い
 */
export type AuditLog = Readonly<{
  id: string;
  actorId: EmployeeId;
  /** 操作した時の権限 */
  actorRoles?: readonly Role[] | undefined;
  action: string;
  targetId: string;
  occurredAt: string;
  detail: string;
  /** 変更前 */
  before?: string | undefined;
  /** 変更後 */
  after?: string | undefined;
  /** 理由やコメント */
  reason?: string | undefined;
  /** データの読み込みで足した監査ログの件数。データの読み込みの記録だけにある */
  importedAuditLogs?: number | undefined;
  /** 1つ前の記録の印。つながりの始まりは空。印を入れる前の記録には無い。要件 I-06 */
  previousHash?: string | undefined;
  /** この記録の印。中身と previousHash の SHA-256。要件 I-06 */
  hash?: string | undefined;
}>;

/** 操作の名前。画面とCSVに出す */
export const auditActionLabels: Readonly<Record<string, string>> = {
  punch: "打刻",
  "request.submit": "申請",
  "request.withdraw": "申請の取り消し",
  "request.approved": "申請の承認",
  "request.returned": "申請の差し戻し",
  "request.firstApproved": "申請の1段目の承認",
  "monthlyClose.confirm": "月の確定",
  "monthlyClose.approve": "月の確定の承認",
  "monthlyClose.sendBack": "月の確定の差し戻し",
  "monthlyClose.close": "月の締め",
  "monthlyClose.reopen": "締めの解除",
  "monthlyClose.changedAfterConfirm": "確定の後の変更で未確定に戻した",
  overtimeAgreementChanged: "36協定の変更",
  closingDayChanged: "締め日の変更",
  payrollExportRuleChanged: "給与向けのCSVの書き出しの決まりの変更",
  payrollLayoutChanged: "給与向けのCSVの列の並びと見出しの変更",
  restIntervalChanged: "勤務間インターバルの変更",
  autoLogoutChanged: "自動でログアウトするまでの時間の変更",
  twoStepApprovalChanged: "2段の承認にする申請の種類の変更",
  workSitesChanged: "勤務先の一覧の変更",
  hourlyAnnualLeaveChanged: "時間単位の年次有給休暇の労使協定の変更",
  "pcLog.import": "パソコンの記録の読み込み",
  "pcLog.replace": "パソコンの記録の置き換え",
  "payroll.exportUnconfirmed": "未確定の給与向けのCSVの書き出し",
  login: "ログイン",
  loginFailed: "ログインの失敗",
  loginLocked: "ログインの一時的な停止",
  secondAdminConfirmed: "2人目のシステム管理者の確かめ",
  logout: "ログアウト",
  firstAdminCreated: "会社と最初の管理者の登録",
  passwordChanged: "パスワードの変更",
  passwordReset: "パスワードの再設定",
  "employee.create": "従業員の登録",
  "employee.update": "従業員の変更",
  calendarChanged: "休日の変更",
  "workStyle.create": "勤務形態の登録",
  "workStyle.update": "勤務形態の変更",
  "shift.assign": "シフトの割り当て",
  "healthInterview.request": "医師の面接指導の申出",
  "healthInterview.accept": "医師の面接指導の申出の受付",
  "healthMeasure.record": "健康・福祉確保措置の記録",
  "onCall.set": "オンコールの待機の日の割り当て",
  "absence.decide": "欠勤と決めた",
  "absence.undo": "欠勤の取り消し",
  leaveTypesChanged: "休暇の種類の変更",
  "leave.attendanceRate": "出勤率の登録",
  "leave.designate": "年次有給休暇の時季指定",
  "leave.plan": "年次有給休暇の計画的付与",
  "leave.withdrawPlan": "年次有給休暇の計画的付与の取り消し",
  "leave.withdrawDesignation": "時季指定の取り消し",
  "employee.hourlyWage": "1時間あたりの賃金の変更",
  "data.import": "データの読み込み",
  "data.reset": "試しのデータへの置き換え",
  "data.cleared": "自社で始めるためのデータの消去",
  "data.export": "データの書き出し",
  "auditLog.verify": "監査ログの確かめ",
};

export const auditActionLabelOf = (action: string) =>
  auditActionLabels[action] ?? action;
