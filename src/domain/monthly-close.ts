import type { EmployeeId } from "./employee";

/**
 * 月の締めの段階。本人の確定、上長の承認、人事の締めの順に進む。要件 G-01
 * 締めた月は変更できず、解除は理由を残す。要件 G-02
 */
export const CloseStage = {
  open: "open",
  confirmed: "confirmed",
  approved: "approved",
  closed: "closed",
} as const;

export type CloseStage = (typeof CloseStage)[keyof typeof CloseStage];

export const closeStageLabels: Readonly<Record<CloseStage, string>> = {
  open: "未確定",
  confirmed: "本人が確定",
  approved: "上長が承認",
  closed: "締め済み",
};

/** 人と月ごとの締めの状態。記録が無い月は未確定 */
export type MonthlyClose = Readonly<{
  id: string;
  employeeId: EmployeeId;
  month: string;
  stage: CloseStage;
  updatedAt: string;
  updatedBy: EmployeeId;
  /**
   * 締めた時の1時間あたりの賃金。締めた月の割増の分は、後で賃金を変えてもこの額で出す（D-059）
   * 締めた時に賃金が無かった人は null。JSON で保存しても残るよう、undefined にしない
   * 締める前の段階と、この項目ができる前に締めた月には無い
   */
  hourlyWage?: number | null | undefined;
  /**
   * 締めた時の給与向けの集計（氏名を除く）。締めた月の給与向けの CSV は、この値で出す（新-72、AC-G23）
   * 計算を直しても、締めた月の値が版で変わらないようにする。締める前の段階と、この項目ができる前に締めた月には無い
   */
  payroll?: Readonly<Record<string, string | number>> | undefined;
}>;

export const monthlyCloseIdOf = (employeeId: EmployeeId, month: string) =>
  `${employeeId}-${month}`;

/** 段階を進める操作と、その前に要る段階と、後の段階 */
export const CloseAction = {
  confirm: "confirm",
  approve: "approve",
  sendBack: "sendBack",
  close: "close",
  reopen: "reopen",
} as const;

export type CloseAction = (typeof CloseAction)[keyof typeof CloseAction];

export const closeTransitions: Readonly<
  Record<CloseAction, Readonly<{ from: CloseStage; to: CloseStage }>>
> = {
  confirm: { from: CloseStage.open, to: CloseStage.confirmed },
  approve: { from: CloseStage.confirmed, to: CloseStage.approved },
  /** 上長は確定を差し戻せる */
  sendBack: { from: CloseStage.confirmed, to: CloseStage.open },
  close: { from: CloseStage.approved, to: CloseStage.closed },
  /** 解除すると未確定に戻り、本人の確定からやり直す */
  reopen: { from: CloseStage.closed, to: CloseStage.open },
};
