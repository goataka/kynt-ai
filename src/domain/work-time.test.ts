import type { Punch, PunchKind } from "./punch";
import { groupByWorkDate, summarizeDay } from "./work-time";

const punchAt = (kind: PunchKind, punchedAt: string): Punch => ({
  id: `${kind}-${punchedAt}`,
  employeeId: "e1",
  kind,
  location: "office",
  punchedAt,
});

describe("summarizeDay", () => {
  it("休憩を除いた働いた時間と休憩の時間を1分単位で出す", () => {
    const punches = [
      punchAt("clockIn", "2026-12-14T00:00:00Z"),
      punchAt("breakStart", "2026-12-14T03:00:00Z"),
      punchAt("breakEnd", "2026-12-14T04:00:00Z"),
      punchAt("clockOut", "2026-12-14T09:00:59Z"),
    ];

    expect(summarizeDay("2026-12-14", punches)).toEqual({
      date: "2026-12-14",
      firstClockIn: "2026-12-14T00:00:00Z",
      lastClockOut: "2026-12-14T09:00:59Z",
      workMinutes: 480,
      breakMinutes: 60,
    });
  });

  it("退勤していない日は、最後の打刻までを数える", () => {
    const punches = [
      punchAt("clockIn", "2026-12-14T00:00:00Z"),
      punchAt("breakStart", "2026-12-14T02:30:00Z"),
    ];

    expect(summarizeDay("2026-12-14", punches)).toMatchObject({
      lastClockOut: undefined,
      workMinutes: 150,
      breakMinutes: 0,
    });
  });
});

describe("groupByWorkDate", () => {
  it("日をまたいだ退勤は、出勤した日に付ける", () => {
    const punches = [
      punchAt("clockIn", "2026-12-14T13:00:00Z"),
      punchAt("clockOut", "2026-12-14T16:00:00Z"),
    ];

    const groups = groupByWorkDate(punches);

    expect([...groups.keys()]).toEqual(["2026-12-14"]);
    expect(groups.get("2026-12-14")).toHaveLength(2);
  });

  it("C-04 D-065 前の勤務が退勤で終わった後の、出勤の無い次の日の打刻は、その日の勤務にする", () => {
    const punches = [
      punchAt("clockIn", "2026-12-14T00:00:00Z"),
      punchAt("clockOut", "2026-12-14T09:00:00Z"),
      // 12-15 は出勤の打刻を忘れ、18時に退勤だけ打った
      punchAt("clockOut", "2026-12-15T09:00:00Z"),
    ];

    const groups = groupByWorkDate(punches);

    expect(groups.get("2026-12-14")).toHaveLength(2);
    expect(groups.get("2026-12-15")).toHaveLength(1);
  });

  it("C-04 D-065 退勤の無い勤務でも、2日後以後の打刻は前の勤務に付けない", () => {
    const punches = [
      punchAt("clockIn", "2026-12-14T00:00:00Z"),
      punchAt("clockOut", "2026-12-16T09:00:00Z"),
    ];

    expect([...groupByWorkDate(punches).keys()]).toEqual([
      "2026-12-14",
      "2026-12-16",
    ]);
  });
});
