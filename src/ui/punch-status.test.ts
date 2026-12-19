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

  it("AC-A08 訪問中は訪問の終了を、訪問を終えた後は次の訪問の開始を大きく出す", () => {
    const start = {
      ...punch(PunchKind.visitStart, "2026-12-17T09:30"),
      place: "A地区1",
    };
    expect(
      punchStatusOf(
        [punch(PunchKind.clockIn, "2026-12-17T09:00"), start],
        today,
      ),
    ).toEqual({
      label: "訪問中（A地区1、09:30から）",
      primary: PunchKind.visitEnd,
      others: [],
    });
    const afterVisit = [
      punch(PunchKind.clockIn, "2026-12-17T09:00"),
      start,
      punch(PunchKind.visitEnd, "2026-12-17T10:30"),
    ];
    expect(punchStatusOf(afterVisit, today, true)).toEqual({
      label: "移動中（10:30に訪問を終了）",
      primary: PunchKind.visitStart,
      others: [PunchKind.breakStart, PunchKind.clockOut],
    });
    // 次の訪問先を入れていなければ、訪問の開始は出さず、退勤を大きく出す
    expect(punchStatusOf(afterVisit, today)).toEqual({
      label: "移動中（10:30に訪問を終了）",
      primary: PunchKind.clockOut,
      others: [PunchKind.breakStart],
    });
  });

  it("AC-A08 場所の名前を入れた時だけ、勤務中に訪問の開始を出す", () => {
    const working = [punch(PunchKind.clockIn, "2026-12-17T09:00")];
    expect(punchStatusOf(working, today).others).toEqual([
      PunchKind.breakStart,
    ]);
    expect(punchStatusOf(working, today, true).others).toEqual([
      PunchKind.breakStart,
      PunchKind.visitStart,
    ]);
  });
});
