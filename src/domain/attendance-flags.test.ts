import { DayType } from "./calendar";
import {
  discrepancyOf,
  flagsOf,
  isUnrecordedWorkday,
} from "./attendance-flags";
import type { AttendanceRequest } from "./request";
import type { DailyResult } from "./time-calculation";
import type { WorkStyle } from "./work-style";

const fixed: WorkStyle = {
  id: "W01",
  name: "固定",
  kind: "fixed",
  scheduledMinutes: 480,
  deemedMinutes: 0,
};

const day = (actualMinutes: number, overrides: Partial<DailyResult> = {}) =>
  ({
    date: "2026-12-16",
    dayType: DayType.workday,
    actualMinutes,
    workingMinutes: actualMinutes,
    breakMinutes: 60,
    scheduledExcessMinutes: 0,
    legalOvertimeMinutes: 0,
    nightMinutes: 0,
    legalHolidayMinutes: 0,
    scheduledHolidayMinutes: 0,
    missingClockOut: false,
    visitCount: 0,
    visitTravelMinutes: 0,
    insufficientBreak: false,
    ...overrides,
  }) satisfies DailyResult;

const overtime = (
  plannedMinutes: number | undefined,
  status: AttendanceRequest["status"] = "approved",
): AttendanceRequest => ({
  id: "r1",
  applicantId: "e1",
  kind: "overtime",
  targetDate: "2026-12-16",
  reason: "締め",
  correctedPunch: undefined,
  plannedMinutes,
  status,
  requestedAt: "2026-12-15T00:00:00Z",
  deciderId: undefined,
  decidedAt: undefined,
  decisionComment: "",
});

const today = "2026-12-25";

describe("L-32 discrepancyOf 申請と実績の乖離", () => {
  it("AC-C15 残業の申請1時間で、実績2時間なら印が付く", () => {
    expect(discrepancyOf(day(600), fixed, [overtime(60)], today)).toBe(
      "申請より60分長い",
    );
  });

  it("違いが30分に満たなければ印は付けない", () => {
    expect(discrepancyOf(day(569), fixed, [overtime(60)], today)).toBe(
      undefined,
    );
  });

  it("申請より30分以上短くても印が付く", () => {
    expect(discrepancyOf(day(480), fixed, [overtime(60)], today)).toBe(
      "申請より60分短い",
    );
  });

  it("承認待ちの申請も数え、取り消しと差し戻しは数えない", () => {
    expect(
      discrepancyOf(day(540), fixed, [overtime(60, "pending")], today),
    ).toBe(undefined);
    expect(
      discrepancyOf(day(540), fixed, [overtime(60, "withdrawn")], today),
    ).toBe("残業の申請なし");
  });

  it("休日に申請なく働くと、休日出勤の申請なしの印が付く", () => {
    expect(
      discrepancyOf(
        day(240, { dayType: DayType.scheduledHoliday }),
        fixed,
        [],
        today,
      ),
    ).toBe("休日出勤の申請なし");
  });

  it.each(["variableMonthly", "variableYearly"] as const)(
    "AC-C44 D-103 変形労働時間制（%s）は、その日の所定と比べ、申請なく長く働くと印が付く",
    (kind) => {
      const long: WorkStyle = { ...fixed, kind, scheduledMinutes: 600 };
      expect(discrepancyOf(day(600), long, [], today)).toBe(undefined);
      expect(discrepancyOf(day(660), long, [], today)).toBe("残業の申請なし");
      expect(discrepancyOf(day(660), long, [overtime(60)], today)).toBe(
        undefined,
      );
    },
  );

  it("今日とそれより後の日、打刻漏れの日、所定の時刻が無い勤務形態は見ない", () => {
    expect(
      discrepancyOf(day(0, { date: today }), fixed, [overtime(60)], today),
    ).toBe(undefined);
    expect(
      discrepancyOf(
        day(0, { missingClockOut: true }),
        fixed,
        [overtime(60)],
        today,
      ),
    ).toBe(undefined);
    expect(discrepancyOf(day(600), { ...fixed, kind: "flex" }, [], today)).toBe(
      undefined,
    );
  });
});

describe("flagsOf", () => {
  it("L-33 AC-K08 16時間を超えると長時間の印。16時間ちょうどは付けない", () => {
    expect(flagsOf(day(16 * 60 + 1), fixed, [], today)).toContain("長時間");
    expect(flagsOf(day(16 * 60), fixed, [], today)).not.toContain("長時間");
  });
});

describe("L-30 打刻も休暇も無い出勤日", () => {
  const input = {
    today: "2026-12-17",
    hireDate: "2026-04-01",
    startedOn: "2026-12-01",
    hasPunch: false,
    hasLeave: false,
  };

  it("AC-C27 打刻も休暇も無いまま過ぎた出勤日に印を付ける", () => {
    expect(isUnrecordedWorkday(day(0), input)).toBe(true);
  });

  it.each([
    ["今日", { today: "2026-12-16" }, {}],
    ["休日", {}, { dayType: DayType.scheduledHoliday }],
    ["打刻がある日", { hasPunch: true }, {}],
    ["休暇の日", { hasLeave: true }, {}],
    ["入社の前", { hireDate: "2026-12-17" }, {}],
    ["退職の後", { retireDate: "2026-12-15" }, {}],
    ["使い始めた日より前", { startedOn: "2026-12-17" }, {}],
  ])("AC-C27 %sには印を付けない", (_, change, dayChange) => {
    expect(
      isUnrecordedWorkday(day(0, dayChange), { ...input, ...change }),
    ).toBe(false);
  });
});
