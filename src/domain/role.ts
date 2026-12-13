export const Role = {
  employee: "employee",
  manager: "manager",
  hr: "hr",
  auditor: "auditor",
  admin: "admin",
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const roleLabels: Readonly<Record<Role, string>> = {
  employee: "従業員",
  manager: "上長",
  hr: "人事・労務",
  auditor: "監査",
  admin: "システム管理者",
};
