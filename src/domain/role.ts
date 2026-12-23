export const Role = {
  employee: "employee",
  manager: "manager",
  hr: "hr",
  auditor: "auditor",
  admin: "admin",
  /** 給与の担当。勤務表を読み、給与向けの集計を書き出すだけで、締めや従業員と会社のルールは変えない。要件 K-32、受け入れ基準 AC-K67 */
  payroll: "payroll",
  /** 36協定の上限超過の知らせを受ける経営者（業務要件の回答、0045） */
  executive: "executive",
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const roleLabels: Readonly<Record<Role, string>> = {
  employee: "従業員",
  manager: "上長",
  hr: "人事・労務",
  auditor: "監査",
  admin: "システム管理者",
  payroll: "給与の担当",
  executive: "経営者",
};
