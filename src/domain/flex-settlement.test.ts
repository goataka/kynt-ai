import { describe, expect, it } from "vitest";
import {
  fiftyHourLimitMinutesOf,
  flexMonthExcessOf,
  flexSettlementMonthsFor,
} from "./flex-settlement";
import { periodFrameMinutesOf } from "./time-calculation";
import {
  WorkStyleKind,
  workStyleProblemsOf,
  type WorkStyle,
} from "./work-style";

const flex = (months?: number, start?: string): WorkStyle => ({
  id: "W92",
  name: "フレックス（3か月）",
  kind: WorkStyleKind.flex,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  flexSettlementMonths: months,
  flexSettlementStartMonth: start,
});

describe("清算期間が1か月を超えるフレックス（B-08）", () => {
  it("L-08 AC-B29 清算期間は1か月から3か月。1か月を超える時は起算の月が要る", () => {
    expect(workStyleProblemsOf(flex(3, "2027-01"))).toEqual([]);
    expect(workStyleProblemsOf(flex(1))).toEqual([]);
    expect(workStyleProblemsOf(flex())).toEqual([]);
    expect(
      workStyleProblemsOf(flex(4, "2027-01")).flatMap((p) => p.fields),
    ).toEqual(["flexSettlementMonths"]);
    expect(workStyleProblemsOf(flex(2)).flatMap((p) => p.fields)).toEqual([
      "flexSettlementStartMonth",
    ]);
  });

  it("AC-B29 起算の月から清算期間の月を数える。年をまたいでも、起算の月より前でも同じ周期", () => {
    expect(flexSettlementMonthsFor(flex(3, "2027-01"), "2027-02")).toEqual([
      "2027-01",
      "2027-02",
      "2027-03",
    ]);
    expect(flexSettlementMonthsFor(flex(3, "2027-01"), "2026-12")).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(flexSettlementMonthsFor(flex(2, "2026-11"), "2027-01")).toEqual([
      "2027-01",
      "2027-02",
    ]);
    expect(flexSettlementMonthsFor(flex(), "2027-02")).toEqual(["2027-02"]);
  });

  it("S-43 1か月の週平均50時間は、50時間×暦日数÷7。31日は221時間25分", () => {
    expect(fiftyHourLimitMinutesOf(31)).toBe(221 * 60 + 25);
    expect(fiftyHourLimitMinutesOf(30)).toBe(214 * 60 + 17);
    expect(fiftyHourLimitMinutesOf(28)).toBe(200 * 60);
  });

  it("L-08 AC-B30 途中の月は週平均50時間を超えた分、最後の月は総枠を超えた残りを足す", () => {
    const notLast = {
      isLast: false,
      periodDays: 90,
      priorWorkedMinutes: 0,
      priorExcessMinutes: 0,
    };
    expect(flexMonthExcessOf(notLast, 13860, 31, periodFrameMinutesOf)).toBe(
      575,
    );
    expect(flexMonthExcessOf(notLast, 9600, 28, periodFrameMinutesOf)).toBe(0);
    const last = {
      isLast: true,
      periodDays: 90,
      priorWorkedMinutes: 13860 + 9600,
      priorExcessMinutes: 575,
    };
    // 総労働 34500 − 各月の法定外 575 − 総枠 30857
    expect(flexMonthExcessOf(last, 11040, 31, periodFrameMinutesOf)).toBe(3068);
  });

  it("AC-B30 最後の月が週平均50時間を超えた時は、その分と総枠の残りを重ねずに足す", () => {
    const last = {
      isLast: true,
      periodDays: 90,
      priorWorkedMinutes: 20000,
      priorExcessMinutes: 0,
    };
    // 月の分 14000 − 13285 = 715。総枠の残りは 34000 − 715 − 30857 = 2428
    expect(flexMonthExcessOf(last, 14000, 31, periodFrameMinutesOf)).toBe(
      715 + 2428,
    );
  });
});
