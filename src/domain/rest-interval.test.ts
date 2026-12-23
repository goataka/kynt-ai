import { defaultCompanySettings } from "./company-settings";
import { PunchKind, type Punch } from "./punch";
import {
  restIntervalOf,
  restIntervalProblemOf,
  restShortagesOf,
  plannedRestShortagesOf,
} from "./rest-interval";
import { groupByWorkDate } from "./work-time";

/** 日本の時刻で打刻を作る */
const punch = (kind: Punch["kind"], local: string): Punch => ({
  id: `${kind}-${local}`,
  employeeId: "E004",
  kind,
  location: "office",
  punchedAt: new Date(`${local}:00+09:00`).toISOString(),
});

const work = (clockIn: string, clockOut: string) => [
  punch(PunchKind.clockIn, clockIn),
  punch(PunchKind.clockOut, clockOut),
];

const shortages = (punches: readonly Punch[], minutes: number) =>
  restShortagesOf(groupByWorkDate(punches), minutes);

describe("L-50 勤務間インターバル（C-07）", () => {
  const lateNight = [
    ...work("2026-12-15T13:00", "2026-12-15T22:00"),
    ...work("2026-12-16T08:00", "2026-12-16T17:00"),
  ];

  it("L-50 AC-C20 休息が11時間に足りない日に印を付ける", () => {
    expect(shortages(lateNight, 11 * 60)).toEqual(
      new Map([["2026-12-16", 10 * 60]]),
    );
  });

  it("L-50 AC-C20 ちょうど11時間なら印を付けない", () => {
    const punches = [
      ...work("2026-12-15T12:00", "2026-12-15T21:00"),
      ...work("2026-12-16T08:00", "2026-12-16T17:00"),
    ];
    expect(shortages(punches, 11 * 60).size).toBe(0);
  });

  it("L-50 AC-C20 日をまたぐ勤務の後も測る", () => {
    const punches = [
      ...work("2026-12-15T18:00", "2026-12-16T02:00"),
      ...work("2026-12-16T10:00", "2026-12-16T19:00"),
    ];
    expect(shortages(punches, 11 * 60)).toEqual(
      new Map([["2026-12-16", 8 * 60]]),
    );
  });

  it("L-50 AC-C20 同じ日に出直した時は、その日の最初の出勤で測る", () => {
    const punches = [
      ...work("2026-12-15T13:00", "2026-12-15T22:00"),
      ...work("2026-12-16T08:00", "2026-12-16T12:00"),
      ...work("2026-12-16T13:00", "2026-12-16T17:00"),
    ];
    expect(shortages(punches, 11 * 60)).toEqual(
      new Map([["2026-12-16", 10 * 60]]),
    );
  });

  it("L-50 AC-C20 退勤の無い前の日は測らない", () => {
    const punches = [
      punch(PunchKind.clockIn, "2026-12-15T13:00"),
      ...work("2026-12-16T08:00", "2026-12-16T17:00"),
    ];
    expect(shortages(punches, 11 * 60).size).toBe(0);
  });

  it("L-50 AC-C21 9時間にすると印を付けない", () => {
    expect(shortages(lateNight, 9 * 60).size).toBe(0);
  });

  it("L-50 AC-C21 0にすると使わない", () => {
    const punches = [
      ...work("2026-12-15T13:00", "2026-12-15T23:30"),
      ...work("2026-12-16T05:00", "2026-12-16T17:00"),
    ];
    expect(shortages(punches, 0).size).toBe(0);
  });

  it("AC-C22 空で始めた時は11時間", () => {
    expect(restIntervalOf(defaultCompanySettings)).toBe(11 * 60);
    expect(
      restIntervalOf({
        ...defaultCompanySettings,
        restIntervalMinutes: undefined,
      }),
    ).toBe(11 * 60);
  });

  it.each([-1, 24 * 60 + 1, 30.5])(
    "AC-C21 休息の時間は0から24時間の分だけ（%s分は入れない）",
    (minutes) => {
      expect(restIntervalProblemOf(minutes)).toContain("0時間から24時間");
    },
  );
});

describe("L-50 AC-C39 組んだシフトの休息の不足", () => {
  const patterns = {
    night: { startTime: "22:00", endTime: "07:00" },
    early: { startTime: "07:00", endTime: "16:00" },
    late: { startTime: "13:00", endTime: "22:00" },
  };
  const dates = ["2027-01-04", "2027-01-05", "2027-01-06"];
  const shortagesOf = (
    plan: Record<string, keyof typeof patterns>,
    interval = 660,
  ) =>
    plannedRestShortagesOf(
      dates,
      (date) => {
        const name = plan[date];
        return name === undefined ? undefined : patterns[name];
      },
      interval,
    );

  it("L-50 AC-C39 夜勤の次の日の早番は、休息が0時間で足りない", () => {
    expect(
      shortagesOf({ "2027-01-04": "night", "2027-01-05": "early" }),
    ).toEqual(new Map([["2027-01-05", 0]]));
  });

  it("L-50 AC-C39 遅番の次の日の早番は、休息が9時間で、11時間に足りない", () => {
    expect(
      shortagesOf({ "2027-01-04": "late", "2027-01-05": "early" }),
    ).toEqual(new Map([["2027-01-05", 540]]));
    expect(
      shortagesOf({ "2027-01-04": "late", "2027-01-05": "early" }, 540),
    ).toEqual(new Map());
  });

  it("L-50 AC-C39 前の日の勤務と重なる時は、重なった時間を負の値で出す", () => {
    expect(
      plannedRestShortagesOf(
        ["2027-01-04", "2027-01-05"],
        (date) =>
          date === "2027-01-04"
            ? { startTime: "22:00", endTime: "09:00" }
            : { startTime: "07:00", endTime: "16:00" },
        660,
      ),
    ).toEqual(new Map([["2027-01-05", -120]]));
  });

  it("L-50 AC-C39 間に勤務の無い日があるか、休息の時間が0の時は出さない", () => {
    expect(
      shortagesOf({ "2027-01-04": "night", "2027-01-06": "early" }),
    ).toEqual(new Map());
    expect(
      shortagesOf({ "2027-01-04": "night", "2027-01-05": "early" }, 0),
    ).toEqual(new Map());
  });
});
