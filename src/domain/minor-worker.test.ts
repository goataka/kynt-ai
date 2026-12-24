import { testEmployees, testWorkStyles } from "../demo/test-data";
import {
  isForbiddenStyleForMinor,
  isMinorOn,
  minorShiftProblemsOf,
  minorWorkProblemsOf,
  patternNightMinutesOf,
} from "./minor-worker";
import type { DailyResult } from "./time-calculation";

const employee = { ...testEmployees[3]!, adultDate: "2027-06-01" };
const styleOf = (id: string) => testWorkStyles.find((w) => w.id === id)!;

const day = (minutes: Partial<DailyResult>) =>
  ({
    legalOvertimeMinutes: 0,
    legalHolidayMinutes: 0,
    nightMinutes: 0,
    ...minutes,
  }) as DailyResult;

describe("L-54 F-08 18歳未満の人", () => {
  it("L-54 AC-F25 18歳になる日の前の日までを18歳未満とし、その日からは18歳として扱う", () => {
    expect(isMinorOn(employee, "2027-05-31")).toBe(true);
    expect(isMinorOn(employee, "2027-06-01")).toBe(false);
    expect(isMinorOn(testEmployees[3]!, "2026-12-01")).toBe(false);
  });

  it("L-54 AC-F25 法定外の時間外、法定休日の労働、深夜の労働を名前で返す", () => {
    expect(minorWorkProblemsOf(day({}))).toEqual([]);
    expect(
      minorWorkProblemsOf(
        day({
          legalOvertimeMinutes: 30,
          legalHolidayMinutes: 60,
          nightMinutes: 15,
        }),
      ),
    ).toEqual(["時間外", "休日労働", "深夜"]);
  });

  it("L-54 AC-F27 フレックスと1か月単位と1年単位の変形は使えず、固定時間とシフトは使える", () => {
    const flex = testWorkStyles.find((w) => w.kind === "flex")!;
    expect(isForbiddenStyleForMinor(flex)).toBe(true);
    expect(
      isForbiddenStyleForMinor({ ...styleOf("W01"), kind: "variableMonthly" }),
    ).toBe(true);
    expect(
      isForbiddenStyleForMinor({ ...styleOf("W01"), kind: "variableYearly" }),
    ).toBe(true);
    expect(isForbiddenStyleForMinor(styleOf("W01"))).toBe(false);
    expect(isForbiddenStyleForMinor(styleOf("W06"))).toBe(false);
  });
});

describe("AC-F38 新-47 18歳未満の人のシフトを組む時点の注意", () => {
  const pattern = (id: string, startTime: string, endTime: string) => ({
    id,
    name: id,
    startTime,
    endTime,
    breakMinutes: 60,
  });
  const early = pattern("P1", "07:00", "16:00");
  const late = pattern("P2", "13:00", "22:00");
  const night = pattern("P3", "22:00", "07:00");
  const dawn = pattern("P4", "04:00", "12:00");

  it("22時から翌5時にかかる分を数える。22時ちょうどに終わる勤務はかからない", () => {
    expect(patternNightMinutesOf(early)).toBe(0);
    expect(patternNightMinutesOf(late)).toBe(0);
    expect(patternNightMinutesOf(night)).toBe(7 * 60);
    expect(patternNightMinutesOf(dawn)).toBe(60);
    expect(patternNightMinutesOf(pattern("P5", "18:00", "23:00"))).toBe(60);
  });

  it("18歳未満の日の、深夜にかかる勤務と法定休日の割り当てを返す", () => {
    const problems = minorShiftProblemsOf(employee, [
      { date: "2026-12-14", pattern: early, legalHoliday: false },
      { date: "2026-12-15", pattern: night, legalHoliday: false },
      { date: "2026-12-20", pattern: early, legalHoliday: true },
      { date: "2026-12-21", pattern: undefined, legalHoliday: false },
    ]);
    expect([...problems]).toEqual([
      ["2026-12-15", ["深夜"]],
      ["2026-12-20", ["法定休日"]],
    ]);
  });

  it("日曜から土曜の所定の合計が40時間を超えた日と、その週の後の日を返す", () => {
    // 2026-12-13 は日曜。8時間の勤務を7日で、6日目に40時間を超え、7日目もすべて超えた分
    const week = ["13", "14", "15", "16", "17", "18", "19"].map((day) => ({
      date: `2026-12-${day}`,
      pattern: early,
      legalHoliday: false,
    }));
    expect([...minorShiftProblemsOf(employee, week)]).toEqual([
      ["2026-12-18", ["1週40時間を超える時間外"]],
      ["2026-12-19", ["1週40時間を超える時間外"]],
    ]);
  });

  it("18歳になる日からと、18歳になる日が空の人には出さない", () => {
    const days = [{ date: "2027-06-01", pattern: night, legalHoliday: true }];
    expect(minorShiftProblemsOf(employee, days).size).toBe(0);
    expect(
      minorShiftProblemsOf({ ...employee, adultDate: undefined }, [
        { date: "2026-12-15", pattern: night, legalHoliday: false },
      ]).size,
    ).toBe(0);
  });
});
