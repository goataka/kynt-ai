import { PunchKind, type Punch } from "./punch";
import { TodayState, todayStateOf, type TodayInput } from "./today-status";

/** 日本の時刻で打刻を作る */
const punch = (kind: Punch["kind"], local: string): Punch => ({
  id: `${kind}-${local}`,
  employeeId: "E004",
  kind,
  location: "office",
  punchedAt: new Date(`${local}:00+09:00`).toISOString(),
});

const now = new Date("2026-12-16T15:00:00+09:00").toISOString();
const base: TodayInput = { punches: [], now, hasLeave: false, isWorkday: true };
const stateOf = (input: Partial<TodayInput>) =>
  todayStateOf({ ...base, ...input });

describe("今日の出勤の状況（M-02）", () => {
  it("AC-M04 勤務中、休憩中、退勤、未出勤、休暇に分ける", () => {
    expect(
      stateOf({ punches: [punch(PunchKind.clockIn, "2026-12-16T09:00")] }),
    ).toBe(TodayState.working);
    expect(
      stateOf({
        punches: [
          punch(PunchKind.clockIn, "2026-12-16T09:00"),
          punch(PunchKind.breakStart, "2026-12-16T14:30"),
        ],
      }),
    ).toBe(TodayState.onBreak);
    expect(
      stateOf({
        punches: [
          punch(PunchKind.clockIn, "2026-12-16T07:00"),
          punch(PunchKind.breakStart, "2026-12-16T11:00"),
          punch(PunchKind.breakEnd, "2026-12-16T12:00"),
          punch(PunchKind.clockOut, "2026-12-16T14:00"),
        ],
      }),
    ).toBe(TodayState.left);
    expect(stateOf({})).toBe(TodayState.notYet);
    expect(stateOf({ hasLeave: true })).toBe(TodayState.onLeave);
  });

  it("AC-M04 休日の人は未出勤に入れない", () => {
    expect(stateOf({ isWorkday: false })).toBe(TodayState.dayOff);
  });

  it("AC-M04 休憩の後に戻った人は勤務中", () => {
    expect(
      stateOf({
        punches: [
          punch(PunchKind.clockIn, "2026-12-16T09:00"),
          punch(PunchKind.breakStart, "2026-12-16T12:00"),
          punch(PunchKind.breakEnd, "2026-12-16T13:00"),
        ],
      }),
    ).toBe(TodayState.working);
  });

  it("AC-M04 前の日の夜に出勤し、0時を過ぎて働いている人は勤務中", () => {
    expect(
      stateOf({
        now: new Date("2026-12-16T02:00:00+09:00").toISOString(),
        punches: [punch(PunchKind.clockIn, "2026-12-15T22:00")],
      }),
    ).toBe(TodayState.working);
  });

  it("AC-M04 AC-C14 出勤から24時間を過ぎた打刻漏れは勤務中に数えない", () => {
    expect(
      stateOf({ punches: [punch(PunchKind.clockIn, "2026-12-15T09:00")] }),
    ).toBe(TodayState.notYet);
  });

  it("AC-M04 前の日の勤務の退勤だけがある人は、今日はまだ出勤していない", () => {
    expect(
      stateOf({
        punches: [
          punch(PunchKind.clockIn, "2026-12-15T22:00"),
          punch(PunchKind.clockOut, "2026-12-16T06:00"),
        ],
      }),
    ).toBe(TodayState.notYet);
  });

  it("AC-M04 休暇の日に打刻した人は、打刻の状況で数える", () => {
    expect(
      stateOf({
        hasLeave: true,
        punches: [punch(PunchKind.clockIn, "2026-12-16T13:00")],
      }),
    ).toBe(TodayState.working);
  });

  it("AC-M04 これからの時刻の打刻は数えない", () => {
    expect(
      stateOf({ punches: [punch(PunchKind.clockIn, "2026-12-16T16:00")] }),
    ).toBe(TodayState.notYet);
  });
});
