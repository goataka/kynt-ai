import type { Employee } from "../domain/employee";
import {
  workStyleKindLabels,
  workStyleProblemsOf,
  type WorkStyle,
} from "../domain/work-style";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";

/**
 * 勤務形態の管理。要件 B-01 から B-06、画面 S-14
 * 暫定：人事・労務とシステム管理者が登録と変更をできる。削除はしない
 */
export class WorkStyleRuleError extends Error {}

export const canManageWorkStyles = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

const idPattern = /^[A-Za-z0-9-]{1,20}$/;

function describe(style: WorkStyle | undefined) {
  if (!style) return "";
  const hours = (minutes: number) => `${minutes / 60}時間`;
  return [
    style.name,
    workStyleKindLabels[style.kind],
    `所定 ${hours(style.scheduledMinutes)}`,
    style.kind === "discretionary"
      ? `みなし ${hours(style.deemedMinutes)}`
      : "",
    style.startTime && style.endTime
      ? `${style.startTime}から${style.endTime}、休憩${style.breakMinutes ?? 0}分`
      : "",
  ]
    .filter((part) => part !== "")
    .join("、");
}

const affectsCalculation = (before: WorkStyle, after: WorkStyle) =>
  before.kind !== after.kind ||
  before.scheduledMinutes !== after.scheduledMinutes ||
  before.deemedMinutes !== after.deemedMinutes;

/**
 * 勤務形態を登録するか、変える。監査ログに変更前と変更後を残す
 * 締めた月がある人が使っている勤務形態は、計算に関わる値（種類、所定、みなし）を変えられない
 * 締めた月の計算が変わるため。名前と始業・終業の表示は変えられる
 */
export function saveWorkStyle(
  dependencies: Dependencies,
  actor: Employee,
  style: WorkStyle,
) {
  if (!canManageWorkStyles(actor)) {
    throw new WorkStyleRuleError(
      "勤務形態を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const { workStyles, employees, monthlyCloses } = dependencies.repositories;
  if (!idPattern.test(style.id)) {
    throw new WorkStyleRuleError(
      "勤務形態の番号は英数字とハイフンで、20文字までにしてください。",
    );
  }
  const next: WorkStyle = {
    ...style,
    name: style.name.trim(),
    deemedMinutes: style.kind === "discretionary" ? style.deemedMinutes : 0,
  };
  const problems = workStyleProblemsOf(next);
  if (problems.length > 0) throw new WorkStyleRuleError(problems.join("\n"));
  const before = workStyles.list().find(({ id }) => id === next.id);
  if (before && affectsCalculation(before, next)) {
    const users = employees
      .list()
      .filter(
        (e) =>
          e.workStyleId === next.id ||
          (e.workStyleChanges ?? []).some((c) => c.workStyleId === next.id),
      )
      .map(({ id }) => id);
    const closed = monthlyCloses
      .list()
      .some(
        ({ employeeId, stage }) =>
          stage === "closed" && users.includes(employeeId),
      );
    if (closed) {
      throw new WorkStyleRuleError(
        "この勤務形態を使う人に締めた月があるので、種類と時間は変えられません。新しい勤務形態を足して、従業員の勤務形態の変更に適用日を付けてください。",
      );
    }
  }
  workStyles.save(next);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: before ? "workStyle.update" : "workStyle.create",
    targetId: next.id,
    detail: next.name,
    before: describe(before),
    after: describe(next),
  });
}
