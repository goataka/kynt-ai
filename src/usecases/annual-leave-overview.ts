import { toBusinessDate } from "../domain/business-date";
import { employeeOn, hasRetiredBy } from "../domain/employee";
import { lastDayBefore } from "../domain/leave";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";
import { fiveDayProgressOf } from "./leave-designation";

/**
 * 全員の年5日の取得と年次有給休暇の残り。AC-E47
 * 年5日に足りない人を先に、その中で期限の近い順に並べ、人事・労務が時季を指定する人をすぐ見つけられるようにする
 * 年5日の義務の無い人（まだ付与が無い、付与が10日未満）は others に分ける。退職した人は入れない
 */
export function annualLeaveOverviewOf(dependencies: Dependencies) {
  const today = toBusinessDate(dependencies.now());
  const people = dependencies.repositories.employees
    .list()
    .filter((employee) => !hasRetiredBy(employee, today))
    .map((employee) => {
      const summary = leaveSummaryOf(dependencies, employee, today);
      const latest = summary.balance.grants.at(-1)?.grantDate;
      // 新しい付与がある人の、前の付与の残り。先に時効になる
      const expiring = summary.balance.grants.find(
        ({ grantDate, remaining }) => remaining > 0 && grantDate !== latest,
      );
      return {
        employee: employeeOn(employee, today),
        /** 期限の来ていない年5日。基準日は1年ごとなので、1人に1つ */
        progress: fiveDayProgressOf(dependencies, employee, today, summary).at(
          -1,
        ),
        hasGrant: summary.balance.grants.length > 0,
        remaining: summary.balance.remaining,
        expiring: expiring && {
          days: expiring.remaining,
          lastDay: lastDayBefore(expiring.expiresOn),
        },
      };
    });
  type Person = (typeof people)[number];
  const isObliged = (
    person: Person,
  ): person is Person & { progress: NonNullable<Person["progress"]> } =>
    person.progress !== undefined;
  return {
    today,
    rows: people
      .filter(isObliged)
      .toSorted(
        (a, b) =>
          Number(b.progress.shortage > 0) - Number(a.progress.shortage > 0) ||
          a.progress.deadline.localeCompare(b.progress.deadline),
      ),
    others: people.filter((person) => !isObliged(person)),
  };
}

export type AnnualLeaveOverviewRow = ReturnType<
  typeof annualLeaveOverviewOf
>["rows"][number];
