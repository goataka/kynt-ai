import { DayType, type CompanyCalendar, dayTypeOf } from "./calendar";
import type { Punch, PunchKind } from "./punch";
import {
  calculateDay,
  calculateMonth,
  type DayInput,
} from "./time-calculation";
import type { WorkStyle } from "./work-style";

const style = (kind: WorkStyle["kind"], scheduledHours = 8): WorkStyle => ({
  id: kind,
  name: kind,
  kind,
  scheduledMinutes: scheduledHours * 60,
  deemedMinutes: 9 * 60,
});

const at = (dateTime: string) => new Date(`${dateTime}:00+09:00`).toISOString();

const punch = (kind: PunchKind, dateTime: string): Punch => ({
  id: `${kind}-${dateTime}`,
  employeeId: "e1",
  kind,
  location: "office",
  punchedAt: at(dateTime),
});

/** 出勤、休憩、退勤の打刻を作る。時刻は日本の時刻 */
function shiftOf(
  date: string,
  start: string,
  end: string,
  rest?: readonly [string, string],
) {
  const endDate = end < start ? nextDay(date) : date;
  const restPunches = rest
    ? [
        punch(
          "breakStart",
          `${rest[0] < start ? nextDay(date) : date}T${rest[0]}`,
        ),
        punch(
          "breakEnd",
          `${rest[1] < start ? nextDay(date) : date}T${rest[1]}`,
        ),
      ]
    : [];
  return [
    punch("clockIn", `${date}T${start}`),
    ...restPunches,
    punch("clockOut", `${endDate}T${end}`),
  ];
}

function nextDay(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

const day = ({
  dayType = DayType.workday,
  ...overrides
}: Partial<DayInput> &
  Pick<DayInput, "punches"> & { dayType?: DayType }): DayInput => ({
  date: "2026-12-01",
  dayTypeOf: () => dayType,
  style: style("fixed"),
  now: "2027-01-01T00:00:00+09:00",
  ...overrides,
});

const calendar: CompanyCalendar = {
  legalHolidayWeekday: 0,
  scheduledHolidayWeekdays: [6],
  holidays: [],
};

describe("L-23 calculateDay 受け入れ基準の計算。日ごとの時間は切り捨てない", () => {
  it("L-01 AC-C01 9:00から20:00、休憩60分は、実労働10時間、法定外2時間", () => {
    const result = calculateDay(
      day({
        punches: shiftOf("2026-12-01", "09:00", "20:00", ["12:00", "13:00"]),
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 600,
      legalOvertimeMinutes: 120,
      scheduledExcessMinutes: 0,
    });
  });

  it("L-01 AC-C02 所定6時間の人が8時間働くと、所定外2時間、法定外0", () => {
    const result = calculateDay(
      day({
        style: style("fixed", 6),
        punches: shiftOf("2026-12-01", "09:00", "18:00", ["12:00", "13:00"]),
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 480,
      scheduledExcessMinutes: 120,
      legalOvertimeMinutes: 0,
    });
  });

  it("L-07 AC-C03 13:00から24:00、休憩60分は、法定外2時間、深夜2時間", () => {
    const result = calculateDay(
      day({
        punches: shiftOf("2026-12-02", "13:00", "00:00", ["17:00", "18:00"]),
        date: "2026-12-02",
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 600,
      legalOvertimeMinutes: 120,
      nightMinutes: 120,
    });
  });

  it("L-07 AC-C04 22:00から翌7:00、休憩5:00から60分は、深夜7時間、法定外0", () => {
    const result = calculateDay(
      day({
        date: "2026-12-02",
        style: style("shift"),
        punches: shiftOf("2026-12-02", "22:00", "07:00", ["05:00", "06:00"]),
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 480,
      nightMinutes: 420,
      legalOvertimeMinutes: 0,
    });
  });

  it("L-03 AC-C06 法定休日の勤務は法定休日の時間とし、法定外に入れない", () => {
    const result = calculateDay(
      day({
        date: "2026-12-13",
        dayType: DayType.legalHoliday,
        punches: shiftOf("2026-12-13", "10:00", "15:00", ["12:00", "13:00"]),
      }),
    );

    expect(result).toMatchObject({
      legalHolidayMinutes: 240,
      legalOvertimeMinutes: 0,
    });
  });

  it("L-03 AC-C16 土曜の夜から日曜の朝の勤務は、日曜0時からの6時間を法定休日とし、土曜の勤務とする", () => {
    const result = calculateDay(
      day({
        date: "2026-12-19",
        dayTypeOf: (date) => dayTypeOf(date, calendar),
        punches: shiftOf("2026-12-19", "22:00", "07:00", ["05:00", "06:00"]),
      }),
    );

    expect(result).toMatchObject({
      date: "2026-12-19",
      dayType: DayType.scheduledHoliday,
      actualMinutes: 480,
      nightMinutes: 420,
      legalHolidayMinutes: 360,
      scheduledHolidayMinutes: 120,
      legalOvertimeMinutes: 0,
    });
  });

  it("L-03 AC-C17 日曜の夜から月曜の朝の勤務は、日曜の2時間だけを法定休日とする", () => {
    const result = calculateDay(
      day({
        date: "2026-12-20",
        dayTypeOf: (date) => dayTypeOf(date, calendar),
        punches: shiftOf("2026-12-20", "22:00", "07:00", ["05:00", "06:00"]),
      }),
    );

    expect(result).toMatchObject({
      dayType: DayType.legalHoliday,
      legalHolidayMinutes: 120,
      nightMinutes: 420,
      legalOvertimeMinutes: 0,
    });
  });

  it.each([
    [
      "L-02 AC-C08 7時間で休憩30分は休憩不足",
      "16:30",
      ["12:00", "12:30"],
      420,
      true,
    ],
    [
      "L-02 AC-C09 6時間ちょうどで休憩なしは不足でない",
      "15:00",
      undefined,
      360,
      false,
    ],
    [
      "L-02 AC-C10 8時間45分で休憩45分は休憩不足",
      "18:30",
      ["12:00", "12:45"],
      525,
      true,
    ],
    [
      "8時間ちょうどで休憩45分は不足でない",
      "17:45",
      ["12:00", "12:45"],
      480,
      false,
    ],
    ["L-02 AC-C09 6時間1分で休憩なしは休憩不足", "15:01", undefined, 361, true],
    [
      "L-02 AC-C08 7時間で休憩45分は不足でない",
      "16:45",
      ["12:00", "12:45"],
      420,
      false,
    ],
    [
      "L-02 AC-C10 8時間1分で休憩45分は休憩不足",
      "17:46",
      ["12:00", "12:45"],
      481,
      true,
    ],
  ] as const)("%s", (_, end, rest, actualMinutes, expected) => {
    const result = calculateDay(
      day({ punches: shiftOf("2026-12-14", "09:00", end, rest) }),
    );

    expect(result.actualMinutes).toBe(actualMinutes);
    expect(result.insufficientBreak).toBe(expected);
  });

  it("L-10 AC-C11 管理監督者は法定外を計算せず、深夜は計算する", () => {
    const result = calculateDay(
      day({
        date: "2026-12-16",
        style: style("manager"),
        punches: shiftOf("2026-12-16", "09:00", "23:00", ["12:00", "13:00"]),
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 780,
      legalOvertimeMinutes: 0,
      nightMinutes: 60,
      insufficientBreak: false,
    });
  });

  it("L-09 AC-C12 裁量労働は、みなし9時間で法定外1時間とし、実労働も残す", () => {
    const result = calculateDay(
      day({
        style: style("discretionary"),
        punches: shiftOf("2026-12-16", "09:00", "21:00", ["12:00", "13:00"]),
      }),
    );

    expect(result).toMatchObject({
      actualMinutes: 660,
      workingMinutes: 540,
      legalOvertimeMinutes: 60,
    });
  });

  it("L-32 AC-C14 前の日に出勤だけの打刻は、出勤から24時間が過ぎると打刻漏れの印が付く", () => {
    const punches = [punch("clockIn", "2026-12-15T09:00")];
    const missingAt = (now: string) =>
      calculateDay(day({ date: "2026-12-15", punches, now: at(now) }))
        .missingClockOut;

    expect(missingAt("2026-12-15T18:00")).toBe(false);
    expect(missingAt("2026-12-16T08:59")).toBe(false);
    expect(missingAt("2026-12-16T09:00")).toBe(true);
  });

  it("L-32 L-33 AC-C14 AC-K08 22時に出勤した夜勤の人は、0時を過ぎて働いていても打刻漏れにしない", () => {
    const punches = [punch("clockIn", "2026-12-15T22:00")];
    const resultAt = (now: string) =>
      calculateDay(day({ date: "2026-12-15", punches, now: at(now) }));

    expect(resultAt("2026-12-16T00:30").missingClockOut).toBe(false);
    expect(resultAt("2026-12-16T21:59").missingClockOut).toBe(false);
    expect(resultAt("2026-12-16T22:00").missingClockOut).toBe(true);
  });

  it("L-32 AC-C14 退勤まで打刻した夜勤は、打刻漏れにしない", () => {
    const result = calculateDay(
      day({
        date: "2026-12-15",
        punches: shiftOf("2026-12-15", "22:00", "07:00", ["02:00", "03:00"]),
        now: at("2026-12-20T00:00"),
      }),
    );

    expect(result.missingClockOut).toBe(false);
  });
});

describe("calculateMonth", () => {
  it("L-01 AC-C05 平日に8時間ずつ働いた週の土曜の4時間は、週40時間を超えた法定外", () => {
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "18:00", ["12:00", "13:00"]),
      ]),
    );
    punchesByDate.set("2026-12-12", shiftOf("2026-12-12", "09:00", "13:00"));

    const result = calculateMonth({
      month: "2026-12",
      style: style("fixed"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    const saturday = result.days.find((d) => d.date === "2026-12-12");
    expect(saturday).toMatchObject({
      scheduledHolidayMinutes: 240,
      legalOvertimeMinutes: 240,
    });
    expect(result).toMatchObject({ workDays: 6, legalOvertimeMinutes: 240 });
  });

  it("L-09 AC-C26 裁量労働で、月曜から金曜にみなし8時間、所定休日の土曜に4時間働くと、週40時間を超えた法定外4時間", () => {
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11"].map((d) => [
        `2026-12-${d}`,
        // 実際は10時間働くが、労働日はみなしの8時間で数える
        shiftOf(`2026-12-${d}`, "09:00", "20:00", ["12:00", "13:00"]),
      ]),
    );
    punchesByDate.set("2026-12-12", shiftOf("2026-12-12", "09:00", "13:00"));

    const result = calculateMonth({
      month: "2026-12",
      style: { ...style("discretionary"), deemedMinutes: 8 * 60 },
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    const saturday = result.days.find((d) => d.date === "2026-12-12");
    expect(saturday).toMatchObject({
      workingMinutes: 240,
      scheduledHolidayMinutes: 240,
      legalOvertimeMinutes: 240,
    });
    expect(result).toMatchObject({
      workDays: 6,
      workingMinutes: 5 * 480 + 240,
      actualMinutes: 5 * 600 + 240,
      legalOvertimeMinutes: 240,
    });
  });

  it("L-09 AC-C26 裁量労働のみなし9時間は、1日の1時間ずつを法定外にし、週40時間では同じ時間を重ねて数えない", () => {
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "18:00", ["12:00", "13:00"]),
      ]),
    );
    punchesByDate.set("2026-12-12", shiftOf("2026-12-12", "09:00", "13:00"));
    // 法定休日の日曜の時間は、週40時間に入れない
    punchesByDate.set("2026-12-13", shiftOf("2026-12-13", "09:00", "13:00"));

    const result = calculateMonth({
      month: "2026-12",
      style: style("discretionary"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    // 平日の法定外は1時間ずつで5時間。週は40時間ちょうどで、土曜の4時間が法定外
    expect(result).toMatchObject({
      legalOvertimeMinutes: 5 * 60 + 240,
      legalHolidayMinutes: 240,
    });
  });

  it("L-10 AC-C11 管理監督者は、週40時間を超えて働いても法定外を計算せず、実労働と深夜は記録する", () => {
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11", "12"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "23:00", ["12:00", "13:00"]),
      ]),
    );

    const result = calculateMonth({
      month: "2026-12",
      style: style("manager"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    expect(result).toMatchObject({
      actualMinutes: 6 * 780,
      legalOvertimeMinutes: 0,
      overSixtyHoursMinutes: 0,
      nightMinutes: 6 * 60,
    });
  });

  it("L-03 AC-C06 週40時間を働いた後の法定休日の時間も、法定外に入れない", () => {
    // 法定休日を土曜にした会社。月曜から金曜に8時間ずつ働き、法定休日の土曜に8時間働く
    const saturdayOff: CompanyCalendar = {
      legalHolidayWeekday: 6,
      scheduledHolidayWeekdays: [0],
      holidays: [],
    };
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11", "12"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "18:00", ["12:00", "13:00"]),
      ]),
    );

    const result = calculateMonth({
      month: "2026-12",
      style: style("fixed"),
      dayTypeOf: (date) => dayTypeOf(date, saturdayOff),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    const saturday = result.days.find((d) => d.date === "2026-12-12");
    expect(saturday).toMatchObject({
      legalHolidayMinutes: 480,
      legalOvertimeMinutes: 0,
    });
    expect(result.legalOvertimeMinutes).toBe(0);
  });

  it("L-06 AC-C07 月の法定外が65時間なら、60時間を超えた分は5時間", () => {
    const weekdays = [
      "01",
      "02",
      "03",
      "04",
      "07",
      "08",
      "09",
      "10",
      "11",
      "14",
      "15",
      "16",
      "17",
    ];
    const longDays = new Map<string, Punch[]>(
      weekdays.map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "08:00", "22:00", ["12:00", "13:00"]),
      ]),
    );

    const result = calculateMonth({
      month: "2026-12",
      style: style("fixed"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => longDays.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    expect(result.legalOvertimeMinutes).toBe(65 * 60);
    expect(result.overSixtyHoursMinutes).toBe(5 * 60);
  });

  it("L-06 AC-C19 平日の法定外58時間と土曜の4時間で62時間。法定休日の8時間は60時間の計算に入れない", () => {
    const fiveHours = [
      "01",
      "02",
      "03",
      "04",
      "07",
      "08",
      "09",
      "10",
      "11",
      "14",
      "15",
    ];
    const punchesByDate = new Map<string, Punch[]>(
      fiveHours.map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "08:00", "22:00", ["12:00", "13:00"]),
      ]),
    );
    punchesByDate.set(
      "2026-12-16",
      shiftOf("2026-12-16", "08:00", "20:00", ["12:00", "13:00"]),
    );
    punchesByDate.set("2026-12-12", shiftOf("2026-12-12", "09:00", "13:00"));
    punchesByDate.set(
      "2026-12-13",
      shiftOf("2026-12-13", "09:00", "18:00", ["12:00", "13:00"]),
    );

    const result = calculateMonth({
      month: "2026-12",
      style: style("fixed"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    expect(result).toMatchObject({
      legalOvertimeMinutes: 62 * 60,
      overSixtyHoursMinutes: 2 * 60,
      legalHolidayMinutes: 8 * 60,
    });
  });

  it("L-08 AC-C13 フレックスの2月は、総労働165時間のうち総枠160時間を超えた5時間が法定外", () => {
    const workdays = Array.from(
      { length: 20 },
      (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`,
    );
    const punchesByDate = new Map<string, Punch[]>(
      workdays.map((date, i) => [
        date,
        shiftOf(date, "09:00", i < 5 ? "19:00" : "18:00", ["12:00", "13:00"]),
      ]),
    );

    const result = calculateMonth({
      month: "2027-02",
      style: style("flex"),
      dayTypeOf: () => DayType.workday,
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2027-03-01T00:00:00+09:00",
    });

    expect(result.workingMinutes).toBe(165 * 60);
    expect(result.legalOvertimeMinutes).toBe(5 * 60);
  });

  it("L-08 AC-C18 フレックスの31日の月は、総枠177時間8分を超えた分が法定外", () => {
    const workdays = Array.from(
      { length: 23 },
      (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`,
    );
    const punchesByDate = new Map<string, Punch[]>(
      workdays.map((date) => [
        date,
        shiftOf(date, "09:00", "17:00", ["12:00", "12:30"]),
      ]),
    );

    const result = calculateMonth({
      month: "2027-03",
      style: style("flex"),
      dayTypeOf: () => DayType.workday,
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2027-04-01T00:00:00+09:00",
    });

    // 23日 × 7時間30分 = 172時間30分。総枠以下なので法定外は0
    expect(result.legalOvertimeMinutes).toBe(0);
    const longer = calculateMonth({
      month: "2027-03",
      style: style("flex"),
      dayTypeOf: () => DayType.workday,
      punchesOf: (date) =>
        punchesByDate.has(date)
          ? shiftOf(date, "09:00", "17:15", ["12:00", "12:30"])
          : [],
      now: "2027-04-01T00:00:00+09:00",
    });
    // 23日 × 7時間45分 = 178時間15分。177時間8分を超えた67分
    expect(longer.legalOvertimeMinutes).toBe(67);
  });

  it("L-08 締め日が20日なら、フレックスの総枠は期間の30日で171時間25分", () => {
    const workdays = Array.from({ length: 20 }, (_, i) =>
      i < 7
        ? `2026-11-${String(24 + i)}`
        : `2026-12-${String(i - 6).padStart(2, "0")}`,
    );
    const punchesByDate = new Map<string, Punch[]>(
      workdays.map((date) => [
        date,
        shiftOf(date, "09:00", "19:00", ["12:00", "13:00"]),
      ]),
    );

    const result = calculateMonth({
      month: "2026-12",
      period: { first: "2026-11-21", last: "2026-12-20" },
      style: style("flex"),
      dayTypeOf: () => DayType.workday,
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
    });

    expect(result.workingMinutes).toBe(180 * 60);
    expect(result.legalOvertimeMinutes).toBe(180 * 60 - (171 * 60 + 25));
  });
});

describe("L-01 所定外と法定外の重なり", () => {
  const sixDays: CompanyCalendar = {
    legalHolidayWeekday: 0,
    scheduledHolidayWeekdays: [],
    holidays: [],
  };
  const sixDayMonth = (kind: WorkStyle["kind"]) => {
    const dates = ["07", "08", "09", "10", "11", "12"].map(
      (d) => `2026-12-${d}`,
    );
    return calculateMonth({
      month: "2026-12",
      style: style(kind, 6),
      dayTypeOf: (date) => dayTypeOf(date, sixDays),
      punchesOf: (date) =>
        dates.includes(date) ? shiftOf(date, "09:00", "16:00") : [],
      now: "2027-01-01T00:00:00+09:00",
    });
  };

  it.each(["fixed", "shift"] as const)(
    "L-01 AC-C25 %s 所定6時間で月曜から土曜に7時間ずつ働くと、週40時間を超えた土曜の2時間は法定外だけに数える",
    (kind) => {
      const month = sixDayMonth(kind);
      const saturday = month.days.find((d) => d.date === "2026-12-12");

      expect(saturday).toMatchObject({
        scheduledExcessMinutes: 0,
        legalOvertimeMinutes: 120,
      });
      // 週の最後に働いた120分が法定外。土曜の所定6時間のうち最後の60分も、週40時間を超えるので法定外
      expect(month.scheduledExcessMinutes).toBe(300);
      expect(month.legalOvertimeMinutes).toBe(120);
    },
  );

  it("L-01 AC-C05 所定休日の時間は日の区分の内訳なので、法定外と重なる", () => {
    const punches = new Map(
      ["07", "08", "09", "10", "11"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "18:00", ["12:00", "13:00"]),
      ]),
    );
    punches.set("2026-12-12", shiftOf("2026-12-12", "09:00", "13:00"));
    const month = calculateMonth({
      month: "2026-12",
      style: style("fixed"),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punches.get(date) ?? [],
      now: "2027-01-01T00:00:00+09:00",
    });

    expect(month.scheduledHolidayMinutes).toBe(240);
    expect(month.legalOvertimeMinutes).toBe(240);
    expect(month.scheduledExcessMinutes).toBe(0);
  });
});

describe("L-56 副業の管理モデル", () => {
  const shortWeek = () => {
    const punchesByDate = new Map<string, Punch[]>(
      ["07", "08", "09", "10", "11"].map((d) => [
        `2026-12-${d}`,
        shiftOf(`2026-12-${d}`, "09:00", "13:00"),
      ]),
    );
    // 法定休日の日曜の2時間は休日労働のまま
    punchesByDate.set("2026-12-13", shiftOf("2026-12-13", "10:00", "12:00"));
    return punchesByDate;
  };
  const monthOf = (kind: WorkStyle["kind"], laterContract: boolean) => {
    const punchesByDate = shortWeek();
    return calculateMonth({
      month: "2026-12",
      style: style(kind, 6),
      dayTypeOf: (date) => dayTypeOf(date, calendar),
      punchesOf: (date) => punchesByDate.get(date) ?? [],
      now: "2026-12-31T00:00:00+09:00",
      laterContract,
    });
  };

  it("AC-C28 後から契約した会社では、4時間ずつ働いた平日の20時間がすべて法定外になり、法定休日の分は休日労働のまま", () => {
    const result = monthOf("fixed", true);

    expect(result).toMatchObject({
      legalOvertimeMinutes: 20 * 60,
      scheduledExcessMinutes: 0,
      legalHolidayMinutes: 120,
    });
    expect(result.days.find((d) => d.date === "2026-12-07")).toMatchObject({
      legalOvertimeMinutes: 240,
      scheduledExcessMinutes: 0,
    });
  });

  it("AC-C28 先に契約した会社と副業の無い人は、1日8時間と週40時間の内なので法定外は無い", () => {
    expect(monthOf("fixed", false).legalOvertimeMinutes).toBe(0);
  });

  it("AC-C28 管理監督者は労働時間の規定から外れるので、後から契約していても法定外にしない（第41条）", () => {
    expect(monthOf("manager", true).legalOvertimeMinutes).toBe(0);
  });

  it("AC-C28 後から契約したフレックスの人は、総枠を超えた分を重ねて数えない", () => {
    expect(monthOf("flex", true).legalOvertimeMinutes).toBe(20 * 60);
  });
});
