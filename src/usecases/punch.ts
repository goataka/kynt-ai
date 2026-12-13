import type { EmployeeId } from "../domain/employee";
import {
  punchKindLabels,
  type Punch,
  type PunchKind,
  type WorkLocation,
} from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";

export type PunchInput = Readonly<{
  employeeId: EmployeeId;
  kind: PunchKind;
  location: WorkLocation;
}>;

export class PunchNotAllowedError extends Error {
  constructor(kind: PunchKind) {
    super(`今は「${punchKindLabels[kind]}」の打刻はできません。`);
    this.name = "PunchNotAllowedError";
  }
}

export function recordPunch(dependencies: Dependencies, input: PunchInput) {
  const { punches } = dependencies.repositories;
  const history = punches.listByEmployee(input.employeeId);
  if (!allowedNextKinds(history).includes(input.kind)) {
    throw new PunchNotAllowedError(input.kind);
  }
  const punch: Punch = {
    ...input,
    id: dependencies.createId(),
    punchedAt: dependencies.now().toISOString(),
  };
  punches.append(punch);
  recordAudit(dependencies, {
    actorId: input.employeeId,
    action: "punch",
    targetId: punch.id,
    detail: `${input.kind} ${input.location}`,
  });
  return punch;
}
