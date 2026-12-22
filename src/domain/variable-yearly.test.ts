import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { defaultOvertimeAgreement } from "./overtime-agreement";
import { periodFrameMinutesOf } from "./time-calculation";
import {
  agreementForStyle,
  variablePeriodMonthsFor,
  workDayLimitOf,
  yearlyScheduleProblemsOf,
  type ScheduledDay,
} from "./variable-yearly";
import {
  WorkStyleKind,
  workStyleProblemsOf,
  type WorkStyle,
} from "./work-style";

const yearly: WorkStyle = {
  id: "W95",
  name: "1年単位の変形",
  kind: WorkStyleKind.variableYearly,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  variablePeriodMonths: 12,
  variablePeriodStartMonth: "2027-04",
  patterns: [
    {
      id: "L",
      name: "長い日",
      startTime: "08:00",
      endTime: "19:00",
      breakMinutes: 60,
    },
  ],
};

const fieldsOf = (style: WorkStyle) =>
  workStyleProblemsOf(style).flatMap((p) => p.fields);

/** first から days 日、dailyMinutes ずつの所定。workOn が false の日は0 */
function schedule(
  first: string,
  days: number,
  dailyMinutes: number,
  workOn: (index: number) => boolean = () => true,
): ScheduledDay[] {
  return Array.from({ length: days }, (_, i) => ({
    date: addDays(first, i),
    scheduledMinutes: workOn(i) ? dailyMinutes : 0,
  }));
}

describe("1年単位の変形の勤務形態（B-08）", () => {
  it("L-13 AC-B32 対象期間は2か月から12か月で、起算の月が要る。勤務パターンは10時間まで", () => {
    expect(fieldsOf(yearly)).toEqual([]);
    expect(fieldsOf({ ...yearly, variablePeriodMonths: 1 })).toContain(
      "variablePeriodMonths",
    );
    expect(fieldsOf({ ...yearly, variablePeriodMonths: 13 })).toContain(
      "variablePeriodMonths",
    );
    expect(
      fieldsOf({ ...yearly, variablePeriodStartMonth: undefined }),
    ).toContain("variablePeriodStartMonth");
    const elevenHours = {
      ...yearly,
      patterns: [
        {
          id: "L",
          name: "長い日",
          startTime: "08:00",
          endTime: "20:00",
          breakMinutes: 60,
        },
      ],
    };
    expect(workStyleProblemsOf(elevenHours).map((p) => p.message)).toContain(
      "勤務パターン「長い日」の労働時間（660分）は、1分から10時間までにしてください（労働基準法施行規則第12条の4）。",
    );
  });

  it("AC-B32 起算の月から対象期間の月を数える", () => {
    expect(variablePeriodMonthsFor(yearly, "2027-04")).toHaveLength(12);
    expect(variablePeriodMonthsFor(yearly, "2028-03")[0]).toBe("2027-04");
    expect(
      variablePeriodMonthsFor(
        {
          ...yearly,
          variablePeriodMonths: 4,
          variablePeriodStartMonth: "2027-01",
        },
        "2027-06",
      ),
    ).toEqual(["2027-05", "2027-06", "2027-07", "2027-08"]);
  });
});

describe("1年単位の変形の所定の限度（B-08）", () => {
  const year = { first: "2027-04-01", last: "2028-03-31" };

  it("S-44 労働日の上限は280日×暦日数÷365を切り捨てた日数", () => {
    expect(workDayLimitOf(366)).toBe(280);
    expect(workDayLimitOf(365)).toBe(280);
    expect(workDayLimitOf(181)).toBe(138);
  });

  it("L-13 AC-B33 1週52時間、連続6日、総枠を超える所定を断る", () => {
    const period = { first: "2027-01-03", last: "2027-02-27" };
    // 日曜から9時間を6日：54時間の週
    const longWeek = schedule("2027-01-03", 7, 540, (i) => i < 6);
    expect(
      yearlyScheduleProblemsOf(period, 2, longWeek, periodFrameMinutesOf),
    ).toEqual([
      "2027-01-03からの週の所定が54時間0分で、1週52時間を超えます（労働基準法施行規則第12条の4）。",
    ]);
    const sevenDays = schedule("2027-01-06", 7, 300);
    expect(
      yearlyScheduleProblemsOf(period, 2, sevenDays, periodFrameMinutesOf),
    ).toEqual([
      "2027-01-12で連続して働く日が7日になります。連続して働く日は6日までにしてください（労働基準法施行規則第12条の4）。",
    ]);
    // 8週（56日）の総枠は320時間。8時間を5日の週を8週と、さらに1日
    const overFrame = schedule(
      "2027-01-03",
      56,
      480,
      (i) => i % 7 >= 1 && i % 7 <= 5,
    );
    const extra = [...overFrame];
    extra[6] = { date: "2027-01-09", scheduledMinutes: 60 };
    expect(
      yearlyScheduleProblemsOf(period, 2, overFrame, periodFrameMinutesOf),
    ).toEqual([]);
    expect(
      yearlyScheduleProblemsOf(period, 2, extra, periodFrameMinutesOf),
    ).toEqual([
      "対象期間（2027-01-03から2027-02-27）の所定の合計321時間0分が、総枠の320時間0分を超えます（労働基準法第32条の4）。",
    ]);
  });

  it("L-13 AC-B33 対象期間が3か月を超える時は、280日の上限と、48時間を超える週の回数を確かめる", () => {
    // 1年で週6日、5時間：313日
    const sixDays = schedule(year.first, 366, 300, (i) => i % 7 !== 3);
    expect(
      yearlyScheduleProblemsOf(year, 12, sixDays, periodFrameMinutesOf),
    ).toContain(
      "対象期間の労働日が314日で、上限の280日（280日×366日÷365）を超えます（労働基準法施行規則第12条の4）。",
    );
    // 2027-04-04（日）から4週続けて、月曜から土曜に8時間20分（50時間の週）
    const longWeeks = schedule("2027-04-04", 28, 500, (i) => i % 7 !== 0);
    const consecutive = yearlyScheduleProblemsOf(
      year,
      12,
      longWeeks,
      periodFrameMinutesOf,
    );
    expect(consecutive).toContain(
      "2027-04-25からの週で、所定が48時間を超える週が4週続きます。連続3週までにしてください（労働基準法施行規則第12条の4）。",
    );
    expect(consecutive).toContain(
      "起算から1か月目からの3か月に、所定が48時間を超える週が4回あります。3回までにしてください（労働基準法施行規則第12条の4）。",
    );
    // 1週おきに4回：連続ではないが、最初の3か月に4回
    const everyOther = [0, 2, 4, 6].flatMap((week) =>
      schedule(addDays("2027-04-04", week * 7), 7, 500, (i) => i !== 0),
    );
    expect(
      yearlyScheduleProblemsOf(year, 12, everyOther, periodFrameMinutesOf),
    ).toEqual([
      "起算から1か月目からの3か月に、所定が48時間を超える週が4回あります。3回までにしてください（労働基準法施行規則第12条の4）。",
    ]);
    // 対象期間が3か月なら、48時間を超える週の回数は確かめない
    const quarter = { first: "2027-04-01", last: "2027-06-30" };
    expect(
      yearlyScheduleProblemsOf(quarter, 3, longWeeks, periodFrameMinutesOf),
    ).toEqual([]);
  });

  it("L-04 AC-B36 対象期間が3か月を超える人の36協定は、月42時間、年320時間まで", () => {
    const capped = agreementForStyle(defaultOvertimeAgreement, yearly);
    expect(capped.monthlyLimitMinutes).toBe(42 * 60);
    expect(capped.yearlyLimitMinutes).toBe(320 * 60);
    expect(capped.specialClause).toEqual(
      defaultOvertimeAgreement.specialClause,
    );
    expect(
      agreementForStyle(defaultOvertimeAgreement, {
        ...yearly,
        variablePeriodMonths: 3,
      }),
    ).toBe(defaultOvertimeAgreement);
  });
});
