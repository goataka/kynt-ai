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
}>;

/** 操作の名前。画面とCSVに出す */
export const auditActionLabels: Readonly<Record<string, string>> = {
  punch: "打刻",
  "request.submit": "申請",
  "request.withdraw": "申請の取り消し",
  "request.approved": "申請の承認",
  "request.returned": "申請の差し戻し",
  "monthlyClose.confirm": "月の確定",
  "monthlyClose.approve": "月の確定の承認",
  "monthlyClose.sendBack": "月の確定の差し戻し",
  "monthlyClose.close": "月の締め",
  "monthlyClose.reopen": "締めの解除",
  overtimeAgreementChanged: "36協定の変更",
  closingDayChanged: "締め日の変更",
  "payroll.exportUnconfirmed": "未確定の給与向けのCSVの書き出し",
  login: "ログイン",
  loginFailed: "ログインの失敗",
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
  leaveTypesChanged: "休暇の種類の変更",
  "leave.attendanceRate": "出勤率の登録",
  "leave.designate": "年次有給休暇の時季指定",
  "leave.withdrawDesignation": "時季指定の取り消し",
  "employee.hourlyWage": "1時間あたりの賃金の変更",
  "data.import": "データの読み込み",
  "data.reset": "試しのデータへの置き換え",
  "data.cleared": "自社で始めるためのデータの消去",
  "data.export": "データの書き出し",
};

export const auditActionLabelOf = (action: string) =>
  auditActionLabels[action] ?? action;
