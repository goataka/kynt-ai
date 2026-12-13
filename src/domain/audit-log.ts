import type { EmployeeId } from "./employee";

/** 誰が、いつ、何をしたかの記録。追記のみ */
export type AuditLog = Readonly<{
  id: string;
  actorId: EmployeeId;
  action: string;
  targetId: string;
  occurredAt: string;
  detail: string;
}>;
