import { describe, expect, it } from "vitest";
import { testEmployees } from "../demo/test-data";
import { decideRequest, submitRequest, withdrawRequest } from "./requests";
import { returnedRequestsToFix } from "./returned-requests";
import { createTestDependencies } from "./test-dependencies";

const at = (dependencies: ReturnType<typeof setup>, now: string) => ({
  ...dependencies,
  now: () => new Date(now),
});

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  return dependencies;
}

const submit = (
  dependencies: ReturnType<typeof setup>,
  targetDate = "2026-12-14",
  reason = "月末の締め",
  resubmitsId?: string,
) =>
  submitRequest(dependencies, {
    applicantId: "E009",
    kind: "overtime",
    targetDate,
    reason,
    correctedPunch: undefined,
    plannedMinutes: 60,
    resubmitsId,
  }).id;
const decide = (
  dependencies: ReturnType<typeof setup>,
  requestId: string,
  decision: "approved" | "returned",
) =>
  decideRequest(dependencies, {
    requestId,
    deciderId: "E003",
    decision,
    comment: "時間を直してください",
  });
const idsOf = (dependencies: ReturnType<typeof setup>, id = "E009") =>
  returnedRequestsToFix(dependencies, id).map((r) => r.id);

describe("まだ直していない、差し戻された申請（AC-D37）", () => {
  it("差し戻された本人の申請だけを数える。承認待ちと承認済みは数えない", () => {
    const dependencies = setup();
    const returned = submit(dependencies);
    const approved = submit(dependencies, "2026-12-15");
    submit(dependencies, "2026-12-16");
    expect(idsOf(dependencies)).toEqual([]);

    decide(dependencies, returned, "returned");
    decide(dependencies, approved, "approved");
    expect(idsOf(dependencies)).toEqual([returned]);
    expect(idsOf(dependencies, "E003")).toEqual([]);
  });

  it("同じ日の同じ種類を出し直すと外す。ほかの日の申請では外さない", () => {
    const dependencies = setup();
    const returned = submit(dependencies);
    decide(dependencies, returned, "returned");
    const later = at(dependencies, "2026-12-14T01:00:00Z");

    submit(later, "2026-12-15");
    expect(idsOf(later)).toEqual([returned]);
    submit(later);
    expect(idsOf(later)).toEqual([]);
  });

  it("同じ日の同じ種類が2件差し戻された時は、1件の出し直しで1件だけを外す（#705 のレビュー）", () => {
    // 出勤と退勤を両方打ち忘れ、打刻修正を2件出して、2件とも差し戻された時など
    const dependencies = setup();
    const first = submit(dependencies);
    const second = submit(dependencies, undefined, "朝の準備");
    const decided = at(dependencies, "2026-12-14T00:30:00Z");
    decide(decided, first, "returned");
    decide(decided, second, "returned");
    expect(idsOf(dependencies)).toHaveLength(2);

    const later = at(dependencies, "2026-12-14T01:00:00Z");
    const again = submit(later);
    expect(idsOf(later)).toHaveLength(1);
    submit(at(dependencies, "2026-12-14T02:00:00Z"), undefined, "朝の準備");
    expect(idsOf(later)).toEqual([]);

    // 出し直した申請がまた差し戻されると、その1件を数える
    decide(at(dependencies, "2026-12-14T03:00:00Z"), again, "returned");
    expect(idsOf(later)).toEqual([again]);
  });

  it("出し直した申請を自分で取り消すと、また数える（#705 のレビュー）", () => {
    const dependencies = setup();
    const returned = submit(dependencies);
    decide(dependencies, returned, "returned");
    const later = at(dependencies, "2026-12-14T01:00:00Z");
    const again = submit(later);
    expect(idsOf(later)).toEqual([]);
    withdrawRequest(later, again, "E009");
    expect(idsOf(later)).toEqual([returned]);
  });

  it("2件差し戻された時に、1件を出し直し、取り消して、また出し直しても、残りの1件を数える（#705 のレビュー）", () => {
    const dependencies = setup();
    const requests = [
      submit(dependencies),
      submit(dependencies, undefined, "朝の準備"),
    ];
    const decided = at(dependencies, "2026-12-14T00:30:00Z");
    requests.forEach((id) => decide(decided, id, "returned"));
    const later = at(dependencies, "2026-12-14T01:00:00Z");
    withdrawRequest(later, submit(later), "E009");
    expect(idsOf(later)).toHaveLength(2);
    submit(at(dependencies, "2026-12-14T02:00:00Z"));
    expect(idsOf(later)).toHaveLength(1);
  });

  it("その日の月を確定すると外す", () => {
    const dependencies = setup();
    decide(dependencies, submit(dependencies), "returned");
    dependencies.repositories.monthlyCloses.save({
      id: "E009-2026-12",
      employeeId: "E009",
      month: "2026-12",
      stage: "confirmed",
      updatedAt: "2026-12-14T00:00:00Z",
      updatedBy: "E009",
    });
    expect(idsOf(dependencies)).toEqual([]);
  });

  it("差し戻されてから31日までは出し、過ぎたら外す", () => {
    const dependencies = setup();
    const returned = submit(dependencies);
    decide(dependencies, returned, "returned");
    expect(idsOf(at(dependencies, "2027-01-14T00:00:00Z"))).toEqual([returned]);
    expect(idsOf(at(dependencies, "2027-01-14T00:00:01Z"))).toEqual([]);
  });

  it("AC-D38 「直して出し直す」から出すと、日を直していても元の申請だけを外す。取り消すと、また数える", () => {
    const dependencies = setup();
    const first = submit(dependencies);
    const second = submit(dependencies, "2026-12-16");
    decide(dependencies, first, "returned");
    decide(dependencies, second, "returned");

    // 2件目と同じ日に直して出しても、2件目の出し直しには数えない
    const later = at(dependencies, "2026-12-14T03:00:00Z");
    const again = submit(later, "2026-12-16", undefined, first);
    expect(idsOf(later)).toEqual([second]);
    withdrawRequest(later, again, "E009");
    expect(idsOf(later)).toEqual([first, second]);
  });

  it("AC-D38 出し直した申請が、また差し戻されたら、新しい方だけを数える", () => {
    const dependencies = setup();
    const first = submit(dependencies);
    decide(dependencies, first, "returned");
    const later = at(dependencies, "2026-12-14T03:00:00Z");
    const again = submit(later, "2026-12-15", undefined, first);
    decide(later, again, "returned");
    expect(idsOf(later)).toEqual([again]);
  });

  it("AC-D38 差し戻されていない申請やほかの人の申請は、元の申請として残さない", () => {
    const dependencies = setup();
    const pending = submit(dependencies);
    const next = submit(dependencies, "2026-12-15", undefined, pending);
    const saved = dependencies.repositories.requests.list();
    expect(saved.find(({ id }) => id === next)?.resubmitsId).toBeUndefined();
    decide(dependencies, pending, "returned");
    const others = submitRequest(dependencies, {
      applicantId: "E010",
      kind: "overtime",
      targetDate: "2026-12-14",
      reason: "月末の締め",
      correctedPunch: undefined,
      plannedMinutes: 60,
      resubmitsId: pending,
    });
    expect(others.resubmitsId).toBeUndefined();
  });
});
