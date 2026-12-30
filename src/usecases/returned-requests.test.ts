import { describe, expect, it } from "vitest";
import { testEmployees } from "../demo/test-data";
import { decideRequest, submitRequest } from "./requests";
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
) =>
  submitRequest(dependencies, {
    applicantId: "E009",
    kind: "overtime",
    targetDate,
    reason: "月末の締め",
    correctedPunch: undefined,
    plannedMinutes: 60,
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
});
