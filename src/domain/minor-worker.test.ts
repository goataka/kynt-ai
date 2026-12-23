import { testEmployees, testWorkStyles } from "../demo/test-data";
import {
  isForbiddenStyleForMinor,
  isMinorOn,
  minorWorkProblemsOf,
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
