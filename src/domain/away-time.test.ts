import { awayDaysOf } from "./away-time";
import type { Punch, PunchKind } from "./punch";

let sequence = 0;
const punch = (kind: PunchKind, punchedAt: string, away?: true): Punch => ({
  id: `p${++sequence}`,
  employeeId: "E004",
  kind,
  location: "remote",
  punchedAt,
  ...(away === undefined ? {} : { away }),
});

describe("中抜けの時間 要件 A-12", () => {
  it("AC-A12 L-65 中抜けの開始から次の休憩の終了までを、勤務日ごとに数え、ふつうの休憩は数えない", () => {
    const days = awayDaysOf([
      // 日本時間 2026-12-14 9:00 出勤、12:00〜13:00 休憩、15:00〜15:40 中抜け、16:30〜16:50 中抜け
      punch("clockIn", "2026-12-14T00:00:00Z"),
      punch("breakStart", "2026-12-14T03:00:00Z"),
      punch("breakEnd", "2026-12-14T04:00:00Z"),
      punch("breakStart", "2026-12-14T06:00:00Z", true),
      punch("breakEnd", "2026-12-14T06:40:00Z"),
      punch("breakStart", "2026-12-14T07:30:00Z", true),
      punch("breakEnd", "2026-12-14T07:50:00Z"),
      punch("clockOut", "2026-12-14T10:00:00Z"),
      // 次の日は終了の無い中抜けだけで、数えない
      punch("clockIn", "2026-12-15T00:00:00Z"),
      punch("breakStart", "2026-12-15T06:00:00Z", true),
    ]);

    expect(days).toEqual([{ date: "2026-12-14", minutes: 60, count: 2 }]);
  });
});
