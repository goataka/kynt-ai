import { PunchKind, WorkLocation, type Punch } from "./punch";
import { calculateDay } from "./time-calculation";
import { visitSummaryOf } from "./visit";
import { DayType } from "./calendar";
import { WorkStyleKind, type WorkStyle } from "./work-style";

const at = (kind: PunchKind, time: string, place?: string): Punch => ({
  id: `${kind}-${time}`,
  employeeId: "E010",
  kind,
  location: WorkLocation.direct,
  punchedAt: new Date(`2026-12-14T${time}:00+09:00`).toISOString(),
  ...(place === undefined ? {} : { place }),
});

// 事業所 9:00 出勤、A 9:30 から 10:30、B 11:00 から 12:00、休憩 12:00 から 13:00、C 13:20 から 14:00、14:30 退勤
const day = [
  at(PunchKind.clockIn, "09:00"),
  at(PunchKind.visitStart, "09:30", "A地区1"),
  at(PunchKind.visitEnd, "10:30"),
  at(PunchKind.visitStart, "11:00", "B地区2"),
  at(PunchKind.visitEnd, "12:00"),
  at(PunchKind.breakStart, "12:00"),
  at(PunchKind.breakEnd, "13:00"),
  at(PunchKind.visitStart, "13:20", "C地区3"),
  at(PunchKind.visitEnd, "14:00"),
  at(PunchKind.clockOut, "14:30"),
];

describe("visitSummaryOf", () => {
  it("L-58 AC-C30 訪問の件数と、訪問先の間の移動の時間を数える。間の休憩、出勤から最初の訪問、最後の訪問から退勤は入れない", () => {
    expect(visitSummaryOf(day)).toEqual({
      visitCount: 3,
      visitTravelMinutes: 50,
    });
  });

  it("L-58 AC-C30 訪問先の間の移動は、働いた時間に入る", () => {
    const style: WorkStyle = {
      id: "W",
      name: "固定",
      kind: WorkStyleKind.fixed,
      scheduledMinutes: 480,
    } as WorkStyle;
    const result = calculateDay({
      date: "2026-12-14",
      dayTypeOf: () => DayType.workday,
      style,
      punches: day,
      now: "2026-12-14T23:00:00Z",
    });
    expect(result.actualMinutes).toBe(270);
    expect(result.breakMinutes).toBe(60);
    expect(result.visitCount).toBe(3);
    expect(result.visitTravelMinutes).toBe(50);
  });

  it("AC-C30 訪問の無い日は0件、0分", () => {
    expect(
      visitSummaryOf([
        at(PunchKind.clockIn, "09:00"),
        at(PunchKind.clockOut, "18:00"),
      ]),
    ).toEqual({ visitCount: 0, visitTravelMinutes: 0 });
  });
});
