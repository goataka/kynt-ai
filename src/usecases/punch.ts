import { toBusinessDate } from "../domain/business-date";
import type { EmployeeId } from "../domain/employee";
import {
  punchKindLabels,
  type Punch,
  type PunchKind,
  type WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";
import { effectivePunchesOf } from "./attendance";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { assertNotRetired } from "./employment";
import { assertNotClosed } from "./monthly-close";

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

export class ClockWentBackError extends Error {
  constructor() {
    super(
      "前の打刻より早い時刻では打刻できません。ブラウザの時計を確かめてください。",
    );
    this.name = "ClockWentBackError";
  }
}

function assertNotBefore(previous: readonly Punch[], now: Date) {
  const last = previous.at(-1);
  if (last && new Date(last.punchedAt) > now) throw new ClockWentBackError();
}

export function recordPunch(dependencies: Dependencies, input: PunchInput) {
  assertNotRetired(dependencies, input.employeeId, "打刻");
  const history = effectivePunchesOf(dependencies, input.employeeId);
  const now = dependencies.now();
  assertNotBefore(history, now);
  const today = toBusinessDate(now);
  assertNotClosed(dependencies, input.employeeId, today);
  if (!allowedNextKinds(history, today).includes(input.kind)) {
    throw new PunchNotAllowedError(input.kind);
  }
  const punch: Punch = {
    ...input,
    id: dependencies.createId(),
    punchedAt: now.toISOString(),
  };
  dependencies.repositories.punches.append(punch);
  recordAudit(dependencies, {
    actorId: input.employeeId,
    action: "punch",
    targetId: punch.id,
    detail: `${input.kind} ${input.location}`,
    after: `${punchKindLabels[input.kind]} ${workLocationLabels[input.location]} ${punch.punchedAt}`,
  });
  return punch;
}
