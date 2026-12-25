import { PunchKind, type Punch } from "./punch";
import {
  bindingMinutesOf,
  driverBindingLabel,
  driverDayProblemsOf,
  driverRestLabel,
  monthlyBindingMinutesOf,
  monthlyBindingStatusOf,
} from "./driver-hours";
import { groupByWorkDate } from "./work-time";

/** 日本の時刻で打刻を作る */
const punch = (kind: Punch["kind"], local: string): Punch => ({
  id: `${kind}-${local}`,
  employeeId: "E013",
  kind,
  location: "office",
  punchedAt: new Date(`${local}:00+09:00`).toISOString(),
});

const work = (clockIn: string, clockOut: string) => [
  punch(PunchKind.clockIn, clockIn),
  punch(PunchKind.clockOut, clockOut),
];

describe("L-52 トラックの運転者の拘束時間と休息期間（F-17）", () => {
  it("L-52 AC-F39 拘束時間は出勤から退勤までで、休憩を含む。退勤が無い日は測らない", () => {
    expect(
      bindingMinutesOf([
        punch(PunchKind.clockIn, "2026-12-15T06:00"),
        punch(PunchKind.breakStart, "2026-12-15T12:00"),
        punch(PunchKind.breakEnd, "2026-12-15T13:00"),
        punch(PunchKind.clockOut, "2026-12-15T19:30"),
      ]),
    ).toBe(13 * 60 + 30);
    expect(
      bindingMinutesOf([punch(PunchKind.clockIn, "2026-12-15T06:00")]),
    ).toBeUndefined();
  });

  it("L-52 AC-F39 拘束時間が15時間を超えた日に印を付け、ちょうど15時間なら付けない", () => {
    const problems = driverDayProblemsOf(
      groupByWorkDate([
        ...work("2026-12-14T05:00", "2026-12-14T20:00"),
        ...work("2026-12-16T05:00", "2026-12-16T20:01"),
      ]),
    );
    expect(problems.get("2026-12-14")).toBeUndefined();
    expect(problems.get("2026-12-16")).toEqual([driverBindingLabel]);
  });

  it("L-52 AC-F39 0時をまたぐ勤務も、出勤した日の拘束時間として測る", () => {
    const problems = driverDayProblemsOf(
      groupByWorkDate(work("2026-12-15T18:00", "2026-12-16T10:00")),
    );
    expect(problems.get("2026-12-15")).toEqual([driverBindingLabel]);
  });

  it("L-52 AC-F39 前の退勤から次の出勤までの休息期間が9時間に足りない日に印を付け、ちょうど9時間なら付けない", () => {
    const problems = driverDayProblemsOf(
      groupByWorkDate([
        ...work("2026-12-14T08:00", "2026-12-14T22:00"),
        ...work("2026-12-15T07:00", "2026-12-15T22:00"),
        ...work("2026-12-16T06:59", "2026-12-16T12:00"),
      ]),
    );
    expect(problems.get("2026-12-15")).toBeUndefined();
    expect(problems.get("2026-12-16")).toEqual([driverRestLabel]);
  });

  it("L-52 AC-F40 1か月の拘束時間を期間の日だけで足し、284時間と310時間で見方を変える", () => {
    const punchesByDate = groupByWorkDate([
      ...work("2026-11-30T08:00", "2026-11-30T20:00"),
      ...work("2026-12-01T08:00", "2026-12-01T20:00"),
      ...work("2026-12-02T08:00", "2026-12-02T18:30"),
    ]);
    expect(
      monthlyBindingMinutesOf(punchesByDate, (d) => d.startsWith("2026-12")),
    ).toBe(22 * 60 + 30);
    expect(monthlyBindingStatusOf(284 * 60)).toBe("原則の284時間の中です");
    expect(monthlyBindingStatusOf(284 * 60 + 1)).toContain("年6か月まで");
    expect(monthlyBindingStatusOf(310 * 60 + 1)).toBe(
      "協定で延ばせる310時間を超えています",
    );
  });
});
