import { describe, expect, it } from "vitest";
import { PunchKind, WorkLocation, type Punch } from "../domain/punch";
import { dayLabel, punchStatusOf } from "./punch-status";

const punch = (kind: PunchKind, at: string): Punch => ({
  id: at,
  employeeId: "E004",
  kind,
  location: WorkLocation.office,
  punchedAt: new Date(`${at}:00+09:00`).toISOString(),
});
const today = "2026-12-17";

describe("AC-K44 打刻の画面の、今の状態と押すボタン", () => {
  it("打刻が無い日は、勤務前で、出勤だけを大きく出す", () => {
    expect(punchStatusOf([], today)).toEqual({
      label: "勤務前",
      primary: PunchKind.clockIn,
      others: [],
    });
  });

  it("出勤の後は、勤務中で、退勤を大きく、休憩の開始をその下に出す", () => {
    const status = punchStatusOf(
      [punch(PunchKind.clockIn, "2026-12-17T09:02")],
      today,
    );
    expect(status).toEqual({
      label: "勤務中（09:02から）",
      primary: PunchKind.clockOut,
      others: [PunchKind.breakStart],
    });
  });

  it("休憩の間は、休憩中で、休憩の終了だけを出す", () => {
    const status = punchStatusOf(
      [
        punch(PunchKind.clockIn, "2026-12-17T09:00"),
        punch(PunchKind.breakStart, "2026-12-17T12:00"),
      ],
      today,
    );
    expect(status).toEqual({
      label: "休憩中（12:00から）",
      primary: PunchKind.breakEnd,
      others: [],
    });
  });

  it("休憩の後は、出勤の時刻からの勤務中に戻る", () => {
    const status = punchStatusOf(
      [
        punch(PunchKind.clockIn, "2026-12-17T09:00"),
        punch(PunchKind.breakStart, "2026-12-17T12:00"),
        punch(PunchKind.breakEnd, "2026-12-17T13:00"),
      ],
      today,
    );
    expect(status.label).toBe("勤務中（09:00から）");
    expect(status.primary).toBe(PunchKind.clockOut);
  });

  it("今日退勤した後は、退勤済みの時刻を出し、出勤を押せる", () => {
    const status = punchStatusOf(
      [
        punch(PunchKind.clockIn, "2026-12-17T09:00"),
        punch(PunchKind.clockOut, "2026-12-17T18:00"),
      ],
      today,
    );
    expect(status.label).toBe("退勤済み（18:00）");
    expect(status.primary).toBe(PunchKind.clockIn);
  });

  it("夜勤や退勤を忘れた時は、前の日の出勤から続いていることと、出勤も押せることを出す", () => {
    const status = punchStatusOf(
      [punch(PunchKind.clockIn, "2026-12-16T22:00")],
      today,
    );
    expect(status).toEqual({
      label: "勤務中（12月16日（水） 22:00から）",
      primary: PunchKind.clockOut,
      others: [PunchKind.clockIn, PunchKind.breakStart],
      continuedFrom: "2026-12-16",
    });
  });

  it("日付を「12月17日（木）」の形で出す", () => {
    expect(dayLabel("2026-12-17")).toBe("12月17日（木）");
    expect(dayLabel("2027-01-03")).toBe("1月3日（日）");
  });
});
