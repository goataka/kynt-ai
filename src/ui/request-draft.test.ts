import { describe, expect, it } from "vitest";
import { testEmployees } from "../demo/test-data";
import { fromBusinessDateTime } from "../domain/business-date";
import type { AttendanceRequest } from "../domain/request";
import { createTestDependencies } from "../usecases/test-dependencies";
import { emptyDraft, requestDraftOf } from "./request-draft";

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  return dependencies;
}

const request = (rest: Partial<AttendanceRequest>): AttendanceRequest => ({
  id: "r1",
  applicantId: "E009",
  kind: "overtime",
  targetDate: "2026-12-10",
  reason: "",
  correctedPunch: undefined,
  status: "returned",
  requestedAt: "2026-12-11T00:00:00Z",
  deciderId: "E003",
  decidedAt: "2026-12-11T01:00:00Z",
  decisionComment: "",
  ...rest,
});
const punchAt = (dateTime: string, kind: "clockOut" | "breakStart") => ({
  kind,
  location: "remote" as const,
  punchedAt: fromBusinessDateTime(dateTime),
  replacesPunchId: undefined,
});

describe("差し戻された申請の中身を、欄に入れる（AC-D38）", () => {
  it("予定の時間を、時間と分に分ける", () => {
    const draft = requestDraftOf(setup(), request({ plannedMinutes: 150 }));
    expect(draft.plannedHours).toBe("2");
    expect(draft.plannedRestMinutes).toBe("30");
  });

  it("打刻修正の種類、時刻、場所を入れる。0時を越えた退勤は、次の日の打刻のままにする", () => {
    const { correction } = requestDraftOf(
      setup(),
      request({
        kind: "punchCorrection",
        correctedPunch: punchAt("2026-12-11T00:30", "clockOut"),
      }),
    );
    expect(correction).toEqual({
      kind: "clockOut",
      time: "00:30",
      nextDay: true,
      location: "remote",
      replacesPunchId: "",
    });
  });

  it("同じ日の打刻は、次の日かどうかを選んだことにしない", () => {
    const { correction, breakEndTime } = requestDraftOf(
      setup(),
      request({
        kind: "punchCorrection",
        correctedPunch: punchAt("2026-12-10T12:00", "breakStart"),
        breakEndPunch: {
          ...punchAt("2026-12-10T13:00", "breakStart"),
          kind: "breakEnd",
        },
      }),
    );
    expect(correction.nextDay).toBeUndefined();
    expect(breakEndTime).toBe("13:00");
  });

  it("休暇の種類と単位を入れる。会社が外した種類は、初めの種類に戻す", () => {
    const dependencies = setup();
    const leaveOf = (typeId: string) =>
      requestDraftOf(
        dependencies,
        request({ kind: "leave", leave: { typeId, unit: "morning" } }),
      ).leave;
    const [first] = dependencies.repositories.settings
      .get()
      .leaveTypes.slice(-1);
    expect(leaveOf(first!.id)).toEqual({ typeId: first!.id, unit: "morning" });
    expect(leaveOf("無い種類")).toEqual(emptyDraft.leave);
  });

  it("振替の日と、代休の元を入れる", () => {
    const draft = requestDraftOf(
      setup(),
      request({ swapDate: "2026-12-16", sourceRequestId: "r0" }),
    );
    expect(draft.swapDate).toBe("2026-12-16");
    expect(draft.sourceRequestId).toBe("r0");
  });
});
