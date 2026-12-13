import { DayType } from "./calendar";
import { discrepancyOf, flagsOf } from "./attendance-flags";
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
