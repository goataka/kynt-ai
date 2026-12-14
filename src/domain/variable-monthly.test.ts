import { DayType, dayTypeOf, type CompanyCalendar } from "./calendar";
import type { Punch, PunchKind } from "./punch";
import { variableDayTypeOf } from "./shift";
import { calculateMonth, type DailyResult } from "./time-calculation";
import { WorkStyleKind, type WorkStyle } from "./work-style";

/*
 * 1か月単位の変形の計算。期待値は docs/design/calculation-foundation-expected.md の B1 から B4
 * 期間は2026年12月1日（火）から31日（木）。日曜が法定休日。土曜は割り当てで決める
 */
const variable: WorkStyle = {
  id: "W90",
  name: "変形",
  kind: WorkStyleKind.variableMonthly,
  scheduledMinutes: 480,
  deemedMinutes: 0,
};

const calendar: CompanyCalendar = {
  legalHolidayWeekday: 0,
  scheduledHolidayWeekdays: [6],
  holidays: [],
};

const at = (date: string, minutes: number) => {
  const time = new Date(`${date}T00:00:00+09:00`);
  time.setUTCMinutes(time.getUTCMinutes() + minutes);
  return time.toISOString();
};

const punch = (kind: PunchKind, date: string, minutes: number): Punch => ({
  id: `${kind}-${date}-${minutes}`,
  employeeId: "e1",
  kind,
  location: "office",
  punchedAt: at(date, minutes),
});

/** その日に、休憩を除いて minutes 分働く打刻。6時間を超える日は12時から60分休む */
function work(date: string, minutes: number): Punch[] {
  if (minutes <= 360) {
    return [
      punch("clockIn", date, 9 * 60),
      punch("clockOut", date, 9 * 60 + minutes),
    ];
  }
  return [
    punch("clockIn", date, 7 * 60),
    punch("breakStart", date, 12 * 60),
    punch("breakEnd", date, 13 * 60),
    punch("clockOut", date, 7 * 60 + minutes + 60),
  ];
}

type Plan = Readonly<Record<string, { scheduled?: number; actual: number }>>;

/** 所定と実労働の表から、12月の期間を計算する。所定が無い日は割り当て無し（所定0） */
function monthOf(plan: Plan) {
  const scheduledOf = (date: string) => plan[date]?.scheduled;
  const result = calculateMonth({
    month: "2026-12",
    period: { first: "2026-12-01", last: "2026-12-31" },
    style: variable,
    styleOn: (date) => ({
      ...variable,
      scheduledMinutes: scheduledOf(date) ?? 0,
    }),
    dayTypeOf: variableDayTypeOf(
      (date) => dayTypeOf(date, calendar),
      (date) => scheduledOf(date) !== undefined,
    ),
    punchesOf: (date) => {
      const actual = plan[date]?.actual;
      return actual === undefined ? [] : work(date, actual);
    },
    now: "2027-01-01T00:00:00+09:00",
  });
  const dayOf = (date: string) =>
    result.days.find((d) => d.date === date) as DailyResult;
  return { result, dayOf };
}

const minutes = (day: DailyResult) => ({
  legalOvertime: day.legalOvertimeMinutes,
  scheduledExcess: day.scheduledExcessMinutes,
});

const dates = (from: number, to: number) =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => `2026-12-${String(from + i).padStart(2, "0")}`,
  );

describe("L-13 1か月単位の変形の法定外（B-07）", () => {
  it("L-13 AC-B19 日の基準は、8時間とその日の所定の大きい方", () => {
    const { result, dayOf } = monthOf({
      "2026-12-02": { scheduled: 600, actual: 660 },
      "2026-12-03": { scheduled: 360, actual: 540 },
      "2026-12-04": { scheduled: 600, actual: 540 },
    });

    expect(minutes(dayOf("2026-12-02"))).toEqual({
      legalOvertime: 60,
      scheduledExcess: 0,
    });
    expect(minutes(dayOf("2026-12-03"))).toEqual({
      legalOvertime: 60,
      scheduledExcess: 120,
    });
    expect(minutes(dayOf("2026-12-04"))).toEqual({
      legalOvertime: 0,
      scheduledExcess: 0,
    });
    expect(result.legalOvertimeMinutes).toBe(120);
  });

  it("L-13 AC-B20 AC-C25 週の基準は、40時間とその週の所定の合計の大きい方。日の法定外は週に、週の法定外は所定外に二重に数えない", () => {
    const plan: Record<string, { scheduled: number; actual: number }> = {};
    dates(7, 10).forEach((d) => (plan[d] = { scheduled: 660, actual: 660 }));
    dates(14, 19).forEach((d) => (plan[d] = { scheduled: 360, actual: 420 }));
    dates(21, 26).forEach((d) => (plan[d] = { scheduled: 360, actual: 420 }));
    plan["2026-12-21"] = { scheduled: 360, actual: 600 };
    const { dayOf } = monthOf(plan);
    const overtimeOf = (from: number, to: number) =>
      dates(from, to).reduce(
        (total, d) => total + dayOf(d).legalOvertimeMinutes,
        0,
      );

    dates(7, 10).forEach((d) =>
      expect(minutes(dayOf(d))).toEqual({
        legalOvertime: 0,
        scheduledExcess: 0,
      }),
    );
    dates(14, 18).forEach((d) =>
      expect(minutes(dayOf(d))).toEqual({
        legalOvertime: 0,
        scheduledExcess: 60,
      }),
    );
    expect(dayOf("2026-12-19").dayType).toBe(DayType.workday);
    expect(minutes(dayOf("2026-12-19"))).toEqual({
      legalOvertime: 120,
      scheduledExcess: 0,
    });
    expect(minutes(dayOf("2026-12-21"))).toEqual({
      legalOvertime: 120,
      scheduledExcess: 120,
    });
    expect(minutes(dayOf("2026-12-26"))).toEqual({
      legalOvertime: 180,
      scheduledExcess: 0,
    });
    expect(overtimeOf(14, 19)).toBe(120);
    expect(overtimeOf(21, 26)).toBe(300);
  });

  it("L-13 AC-B21 AC-C25 期間の総枠を超えた分を、期間の最後の日の法定外にし、その分を所定外から引く", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {};
    dates(1, 30)
      .filter((d) => dayTypeOf(d, calendar) === DayType.workday)
      .forEach((d) => (plan[d] = { scheduled: 480, actual: 480 }));
    plan["2026-12-31"] = { scheduled: 60, actual: 120 };
    const { result, dayOf } = monthOf(plan);

    expect(Object.keys(plan)).toHaveLength(23);
    expect(result.workingMinutes).toBe(10680);
    expect(minutes(dayOf("2026-12-31"))).toEqual({
      legalOvertime: 52,
      scheduledExcess: 8,
    });
    expect(result.legalOvertimeMinutes).toBe(52);
  });

  it("L-13 AC-B21 AC-B27 割り当ての無い平日は所定休日。総枠を超えた分はその日の法定外にし、所定外は無い", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {};
    dates(1, 30)
      .filter((d) => dayTypeOf(d, calendar) === DayType.workday)
      .forEach((d) => (plan[d] = { scheduled: 480, actual: 480 }));
    plan["2026-12-31"] = { actual: 120 };
    const { result, dayOf } = monthOf(plan);

    expect(dayOf("2026-12-31")).toMatchObject({
      dayType: DayType.scheduledHoliday,
      scheduledHolidayMinutes: 120,
      legalOvertimeMinutes: 52,
      scheduledExcessMinutes: 0,
    });
    expect(result.legalOvertimeMinutes).toBe(52);
  });

  it("L-13 AC-B21 AC-C25 最後の日に所定外が足りなければ、前の日の所定外から引く", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {};
    dates(1, 30)
      .filter((d) => dayTypeOf(d, calendar) === DayType.workday)
      .forEach((d) => (plan[d] = { scheduled: 480, actual: 480 }));
    dates(21, 25).forEach((d) => (plan[d] = { scheduled: 420, actual: 480 }));
    plan["2026-12-31"] = { scheduled: 120, actual: 120 };
    const { result, dayOf } = monthOf(plan);

    expect(result.workingMinutes).toBe(10680);
    expect(minutes(dayOf("2026-12-31"))).toEqual({
      legalOvertime: 52,
      scheduledExcess: 0,
    });
    expect(dayOf("2026-12-25").scheduledExcessMinutes).toBe(8);
    expect(dayOf("2026-12-24").scheduledExcessMinutes).toBe(60);
    expect(result.legalOvertimeMinutes).toBe(52);
    expect(result.scheduledExcessMinutes).toBe(248);
  });

  it("L-13 AC-B21 総枠ちょうどなら、期間の法定外は0", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {};
    dates(1, 30)
      .filter((d) => dayTypeOf(d, calendar) === DayType.workday)
      .forEach((d) => (plan[d] = { scheduled: 480, actual: 480 }));
    plan["2026-12-31"] = { actual: 68 };
    const { result } = monthOf(plan);

    expect(result.workingMinutes).toBe(10628);
    expect(result.legalOvertimeMinutes).toBe(0);
  });

  it("L-13 AC-B23 期間の端の週は、期間の中の日だけを数え、40時間を日数で按分した基準と比べる", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {
      "2026-11-30": { scheduled: 480, actual: 480 },
    };
    dates(1, 4).forEach((d) => (plan[d] = { scheduled: 360, actual: 480 }));
    const { result, dayOf } = monthOf(plan);

    expect(result.days[0]?.date).toBe("2026-12-01");
    dates(1, 3).forEach((d) =>
      expect(minutes(dayOf(d))).toEqual({
        legalOvertime: 0,
        scheduledExcess: 120,
      }),
    );
    expect(minutes(dayOf("2026-12-04"))).toEqual({
      legalOvertime: 206,
      scheduledExcess: 0,
    });
  });

  it("L-13 割り当ての無い土曜は、会社の暦のとおり所定休日", () => {
    const { dayOf } = monthOf({ "2026-12-05": { actual: 240 } });

    expect(dayOf("2026-12-05").dayType).toBe(DayType.scheduledHoliday);
    expect(dayOf("2026-12-05").scheduledHolidayMinutes).toBe(240);
  });

  it("L-13 L-03 AC-B24 法定休日に割り当てた所定は、週の基準に入れない。法定休日の労働は休日労働のまま", () => {
    const plan: Record<string, { scheduled?: number; actual: number }> = {
      "2026-12-06": { scheduled: 480, actual: 480 },
      "2026-12-12": { actual: 480 },
    };
    dates(7, 11).forEach((d) => (plan[d] = { scheduled: 480, actual: 480 }));
    const { dayOf } = monthOf(plan);
    const overtimeOf = dates(6, 12).reduce(
      (total, d) => total + dayOf(d).legalOvertimeMinutes,
      0,
    );

    expect(dayOf("2026-12-06").dayType).toBe(DayType.legalHoliday);
    expect(dayOf("2026-12-06").legalHolidayMinutes).toBe(480);
    expect(dayOf("2026-12-06").legalOvertimeMinutes).toBe(0);
    expect(dayOf("2026-12-12").legalOvertimeMinutes).toBe(480);
    expect(overtimeOf).toBe(480);
  });
});
