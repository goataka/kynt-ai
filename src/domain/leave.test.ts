import { addDays } from "./calendar";
import {
  addMonths,
  annualLeaveBalance,
  annualLeaveGrants,
  fiveDayStatuses,
  isProportional,
  leaveLedgerOf,
  plannedAnnualLeaveBalance,
  type TakenLeave,
  type WeeklySchedule,
} from "./leave";

const annual = (date: string, unit: TakenLeave["unit"] = "full") => ({
  date,
  typeId: "annual",
  unit,
});

describe("addMonths", () => {
  it.each([
    ["2026-04-01", 6, "2026-10-01"],
    ["2026-08-31", 6, "2027-02-28"],
    ["2027-01-31", -3, "2026-10-31"],
  ] as const)("%s に %i か月を足すと %s", (date, months, expected) => {
    expect(addMonths(date, months)).toBe(expected);
  });
});

describe("L-11 annualLeaveGrants 第39条第1項、第2項", () => {
  it("AC-E01 2026-04-01入社は、2026-10-01に10日", () => {
    expect(annualLeaveGrants("2026-04-01", "2026-12-31")).toEqual([
      { grantDate: "2026-10-01", days: 10, expiresOn: "2028-10-01" },
    ]);
  });

  it("AC-E02 2024-04-01入社は、2026-10-01に12日", () => {
    expect(
      annualLeaveGrants("2024-04-01", "2026-12-31").map((g) => [
        g.grantDate,
        g.days,
      ]),
    ).toEqual([
      ["2024-10-01", 10],
      ["2025-10-01", 11],
      ["2026-10-01", 12],
    ]);
  });

  it("6年6か月から後は毎年20日", () => {
    const grants = annualLeaveGrants("2015-04-01", "2026-12-31");
    expect(grants.map((g) => g.days)).toEqual([
      10, 11, 12, 14, 16, 18, 20, 20, 20, 20, 20, 20,
    ]);
  });

  it("6か月に満たない人には無い", () => {
    expect(annualLeaveGrants("2026-07-01", "2026-12-31")).toEqual([]);
  });
});

describe("L-11 annualLeaveGrants の出勤率8割 第39条第1項、第2項", () => {
  const rate = (grantDate: string, workDays: number, attendedDays: number) =>
    ({ grantDate, workDays, attendedDays }) as const;

  it("AC-E10 出勤率が8割未満の基準日には付与せず、次の基準日は勤続どおりの日数", () => {
    const grants = annualLeaveGrants(
      "2024-04-01",
      "2026-10-01",
      undefined,
      (date) => (date === "2025-10-01" ? rate(date, 245, 184) : undefined),
    );

    expect(grants.map((g) => [g.grantDate, g.days])).toEqual([
      ["2024-10-01", 10],
      ["2025-10-01", 0],
      ["2026-10-01", 12],
    ]);
    expect(grants[1]?.belowAttendance).toEqual(rate("2025-10-01", 245, 184));
  });

  it("AC-E10 ちょうど8割は付与する。入れていない基準日も付与する", () => {
    const grants = annualLeaveGrants(
      "2026-04-01",
      "2026-10-01",
      undefined,
      (date) => rate(date, 245, 196),
    );

    expect(grants).toEqual([
      { grantDate: "2026-10-01", days: 10, expiresOn: "2028-10-01" },
    ]);
  });
});

describe("L-14 annualLeaveGrants の比例付与 第39条第3項", () => {
  const weekly = (days: number, minutes: number) => (): WeeklySchedule => ({
    days,
    minutes,
  });

  it("AC-E18 週3日、週18時間の人は2026-04-01入社なら2026-10-01に5日", () => {
    expect(
      annualLeaveGrants("2026-04-01", "2026-12-31", weekly(3, 18 * 60)),
    ).toEqual([
      {
        grantDate: "2026-10-01",
        days: 5,
        proportional: true,
        expiresOn: "2028-10-01",
      },
    ]);
  });

  it("AC-E19 週4日、週24時間の人は6年6か月で15日", () => {
    const grants = annualLeaveGrants(
      "2019-04-01",
      "2026-12-31",
      weekly(4, 24 * 60),
    );
    expect(grants.find((g) => g.grantDate === "2025-10-01")?.days).toBe(15);
  });

  it.each([
    [4, [7, 8, 9, 10, 12, 13, 15, 15]],
    [3, [5, 6, 6, 8, 9, 10, 11, 11]],
    [2, [3, 4, 4, 5, 6, 6, 7, 7]],
    [1, [1, 2, 2, 2, 3, 3, 3, 3]],
  ] as const)(
    "AC-E19 週%i日の人は、表のすべての段を付与する",
    (days, expected) => {
      const grants = annualLeaveGrants(
        "2018-04-01",
        "2026-04-30",
        weekly(days, days * 5 * 60),
      );
      expect(grants.map((g) => g.days)).toEqual(expected);
    },
  );

  it.each([
    ["週4日、週30時間", 4, 30 * 60],
    ["週5日、週20時間", 5, 20 * 60],
  ] as const)("AC-E20 %sの人は比例付与にせず10日から", (_, days, minutes) => {
    expect(isProportional({ days, minutes })).toBe(false);
    expect(
      annualLeaveGrants("2026-04-01", "2026-12-31", weekly(days, minutes)),
    ).toEqual([{ grantDate: "2026-10-01", days: 10, expiresOn: "2028-10-01" }]);
  });

  it("付与日数は基準日の週の所定で決める", () => {
    const grants = annualLeaveGrants("2025-04-01", "2026-12-31", (date) =>
      date < "2026-04-01"
        ? { days: 3, minutes: 18 * 60 }
        : { days: 5, minutes: 40 * 60 },
    );
    expect(grants.map((g) => [g.grantDate, g.days])).toEqual([
      ["2025-10-01", 5],
      ["2026-10-01", 11],
    ]);
  });

  it("L-12 AC-E21 週3日の人は、10日付与なら年5日の対象、9日なら対象外", () => {
    const fiveYears = annualLeaveGrants(
      "2021-04-01",
      "2026-12-31",
      weekly(3, 18 * 60),
    ).filter((g) => g.grantDate === "2026-10-01");
    const fourYears = annualLeaveGrants(
      "2022-04-01",
      "2026-12-31",
      weekly(3, 18 * 60),
    ).filter((g) => g.grantDate === "2026-10-01");
    expect(fiveYears[0]?.days).toBe(10);
    expect(fourYears[0]?.days).toBe(9);
    expect(fiveDayStatuses(fiveYears, [], "2026-12-31")).toHaveLength(1);
    expect(fiveDayStatuses(fourYears, [], "2026-12-31")).toEqual([]);
  });
});

describe("L-11 annualLeaveBalance", () => {
  const grants = annualLeaveGrants("2024-04-01", "2026-12-31");

  it("AC-E03 半日を2回取ると、残日数が1日減る", () => {
    const e007 = annualLeaveGrants("2026-04-01", "2026-12-31");

    const result = annualLeaveBalance(
      e007,
      [annual("2026-12-17", "morning"), annual("2026-12-18", "afternoon")],
      "2026-12-31",
    );

    expect(result.remaining).toBe(9);
  });

  it("2年で使えなくなり、古い付与から先に引く", () => {
    const result = annualLeaveBalance(
      grants,
      [annual("2025-11-01"), annual("2026-11-01")],
      "2026-12-31",
    );

    // 2024-10-01の10日は2026-10-01で消える。2025-11-01の取得は 2024-10-01 の分から引く
    expect(result.grants.map((g) => [g.grantDate, g.remaining])).toEqual([
      ["2025-10-01", 10],
      ["2026-10-01", 12],
    ]);
    expect(result.remaining).toBe(22);
  });

  it("年次有給休暇でない休暇は引かない", () => {
    const result = annualLeaveBalance(
      grants,
      [{ date: "2026-11-01", typeId: "special", unit: "full" }],
      "2026-12-31",
    );
    expect(result.remaining).toBe(23);
  });
});

describe("L-15 AC-E28 plannedAnnualLeaveBalance 承認済みの予定を引いた残り", () => {
  const fullDays = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => annual(addDays(from, i)));

  it("AC-E28 今日より後の承認済みの休暇は、今日の時点の残りから引かず、予定を引いた残りから引く。半日は0.5日", () => {
    const grants = annualLeaveGrants("2026-04-01", "2026-12-31");
    const taken = [
      annual("2026-12-17", "morning"),
      annual("2026-12-18", "afternoon"),
      annual("2026-12-25", "afternoon"),
    ];

    expect(annualLeaveBalance(grants, taken, "2026-12-21").remaining).toBe(9);
    const planned = plannedAnnualLeaveBalance(grants, taken, "2026-12-21");
    expect(planned.remaining).toBe(8.5);
    expect(planned.plannedDays).toBe(0.5);
    expect(planned.fromFutureGrants).toBe(0);
  });

  it("AC-E28 今日の休暇は今日の時点の残りに入り、先の予定が無ければ2つの残りは同じ", () => {
    const grants = annualLeaveGrants("2026-04-01", "2026-12-31");
    const taken = [annual("2026-12-25")];

    expect(annualLeaveBalance(grants, taken, "2026-12-25").remaining).toBe(9);
    expect(
      plannedAnnualLeaveBalance(grants, taken, "2026-12-25"),
    ).toMatchObject({
      remaining: 9,
      plannedDays: 0,
    });
  });

  it("AC-E28 期限をまたぐ予定は、期限の前の日なら古い付与から、期限の後の日なら使える次の付与から引く", () => {
    // 2024-10-01の10日は2026-10-01に時効。今日は2026-09-01
    const grants = annualLeaveGrants("2024-04-01", "2026-10-05");
    const taken = [
      ...fullDays("2025-11-03", 4),
      annual("2026-09-15"),
      annual("2026-10-05", "morning"),
    ];

    const today = annualLeaveBalance(grants, taken, "2026-09-01");
    expect(today.grants.map((g) => [g.grantDate, g.remaining])).toEqual([
      ["2024-10-01", 6],
      ["2025-10-01", 11],
    ]);
    const planned = plannedAnnualLeaveBalance(grants, taken, "2026-09-01");
    expect(planned.grants.map((g) => [g.grantDate, g.remaining])).toEqual([
      ["2024-10-01", 5],
      ["2025-10-01", 10.5],
    ]);
    expect(planned.remaining).toBe(15.5);
    expect(planned.fromFutureGrants).toBe(0);
    expect(today.remaining - planned.remaining).toBe(planned.plannedDays);
  });

  it("AC-E28 付与の日をまたぐ予定は、残っている古い付与から先に引き、足りない分だけその日に付与される分から引く", () => {
    // 今日は2026-09-01。2026-10-01に11日付与される
    const grants = annualLeaveGrants("2025-04-01", "2026-10-06");
    const taken = [
      ...fullDays("2025-11-03", 9),
      annual("2026-10-05"),
      annual("2026-10-06", "afternoon"),
    ];

    expect(annualLeaveBalance(grants, taken, "2026-09-01").remaining).toBe(1);
    const planned = plannedAnnualLeaveBalance(grants, taken, "2026-09-01");
    expect(planned.grants.map((g) => [g.grantDate, g.remaining])).toEqual([
      ["2025-10-01", 0],
    ]);
    expect(planned.remaining).toBe(0);
    expect(planned.plannedDays).toBe(1.5);
    expect(planned.fromFutureGrants).toBe(0.5);
    expect(planned.shortage).toBe(0);
    // 予定を最後の日まで引いた時の、2026-10-01の付与の残りと同じ
    expect(
      annualLeaveBalance(grants, taken, "2026-10-06").grants.map((g) => [
        g.grantDate,
        g.remaining,
      ]),
    ).toEqual([
      ["2025-10-01", 0],
      ["2026-10-01", 10.5],
    ]);
  });

  it("年次有給休暇でない休暇は、予定でも引かない", () => {
    const grants = annualLeaveGrants("2026-04-01", "2026-12-31");
    const planned = plannedAnnualLeaveBalance(
      grants,
      [{ date: "2026-12-25", typeId: "special", unit: "full" }],
      "2026-12-21",
    );
    expect(planned).toMatchObject({ remaining: 10, plannedDays: 0 });
  });
});

describe("L-12 fiveDayStatuses 第39条第7項", () => {
  const grants = annualLeaveGrants("2026-04-01", "2027-12-31");

  it("AC-E04 期限の3か月前に5日未満なら知らせる", () => {
    const taken = [
      annual("2026-12-17", "morning"),
      annual("2026-12-18", "afternoon"),
    ];

    expect(fiveDayStatuses(grants, taken, "2027-06-30")[0]).toMatchObject({
      deadline: "2027-10-01",
      takenDays: 1,
      needsNotice: false,
    });
    expect(fiveDayStatuses(grants, taken, "2027-07-01")[0]).toMatchObject({
      needsNotice: true,
      missed: false,
    });
    expect(fiveDayStatuses(grants, taken, "2027-10-01")[0]).toMatchObject({
      needsNotice: false,
      missed: true,
    });
  });

  it("L-12 AC-E12 半日休暇は、年5日の数に0.5日として入れる", () => {
    expect(
      fiveDayStatuses(
        grants,
        [annual("2026-12-17", "morning")],
        "2027-01-01",
      )[0]?.takenDays,
    ).toBe(0.5);
  });

  it("5日を取っていれば知らせない", () => {
    const taken = ["01", "02", "03", "04", "05"].map((d) =>
      annual(`2027-03-${d}`),
    );
    expect(fiveDayStatuses(grants, taken, "2027-08-01")[0]).toMatchObject({
      takenDays: 5,
      needsNotice: false,
    });
  });
});

describe("L-22 leaveLedgerOf 施行規則第24条の7、第71条", () => {
  const grants = annualLeaveGrants("2015-04-01", "2027-12-31");

  it("L-22 AC-E05 基準日ごとに、その1年に取った日と、半日を0.5日とした取得日数を出す", () => {
    const taken = [
      annual("2026-09-30"),
      annual("2026-10-01"),
      annual("2026-12-17", "morning"),
      annual("2027-09-30", "afternoon"),
      annual("2027-10-01"),
      { date: "2026-11-02", typeId: "refresh", unit: "full" as const },
    ];
    const row = leaveLedgerOf(grants, taken, "2027-12-31").find(
      (r) => r.grant.grantDate === "2026-10-01",
    );
    expect(row?.periodEndsOn).toBe("2027-10-01");
    expect(row?.taken.map((t) => t.date)).toEqual([
      "2026-10-01",
      "2026-12-17",
      "2027-09-30",
    ]);
    expect(row?.takenDays).toBe(2);
  });

  it("L-22 AC-E27 年休を与えた期間（基準日から1年）の満了後3年までは載せ、過ぎたら載せない", () => {
    const grantDates = (today: string) =>
      leaveLedgerOf(grants, [], today).map((r) => r.grant.grantDate);

    // 2023-10-01の付与の期間は2024-09-30まで。その後3年の2027-09-30まで残す
    expect(grantDates("2027-01-01")).toContain("2023-10-01");
    expect(grantDates("2027-09-30")).toContain("2023-10-01");
    expect(grantDates("2027-10-01")).not.toContain("2023-10-01");
    expect(grantDates("2027-10-01")[0]).toBe("2024-10-01");
  });
});

describe("管理簿の付与ごとの使った日数と残り（D-058）", () => {
  const grants = annualLeaveGrants("2018-04-01", "2026-12-24");
  const days = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => annual(addDays(from, i)));
  // 2025年3月の6日は、まだ残っていた2023-10-01の付与から引く。2026年8月の8日は、次の基準日の後でも2024-10-01の付与から引く
  const taken = [...days("2025-03-03", 6), ...days("2026-08-03", 8)];
  const rows = leaveLedgerOf(grants, taken, "2026-12-24");
  const rowOf = (date: string) => rows.find((r) => r.grant.grantDate === date);

  it("L-22 AC-E05 古い付与から使った日数と、時効で消えた日数と、残りを出す", () => {
    expect(rowOf("2023-10-01")).toMatchObject({
      takenDays: 0,
      usedDays: 6,
      expiredDays: 12,
      remainingDays: 0,
    });
    expect(rowOf("2024-10-01")).toMatchObject({
      takenDays: 6,
      usedDays: 8,
      expiredDays: 12,
      remainingDays: 0,
    });
    expect(rowOf("2025-10-01")).toMatchObject({
      takenDays: 8,
      usedDays: 0,
      remainingDays: 20,
    });
  });

  it("L-22 AC-E05 どの付与も、付与日数＝使った日数＋時効で消えた日数＋残り", () => {
    rows.forEach((row) => {
      expect(row.usedDays + (row.expiredDays ?? 0) + row.remainingDays).toBe(
        row.grant.days,
      );
    });
  });
});

describe("先の日付の休暇を取得に数えない（D-024）", () => {
  const grants = annualLeaveGrants(
    "2020-04-01",
    "2026-12-20",
    (): WeeklySchedule => ({ days: 5, minutes: 40 * 60 }),
  ).filter((g) => g.grantDate === "2026-10-01");
  const taken = [
    annual("2026-11-02"),
    annual("2026-12-20"),
    annual("2027-01-04"),
    annual("2027-01-05"),
    annual("2027-01-06"),
  ];

  it("L-12 AC-E29 年5日は今日までの日だけを取得と数え、先の予定は別に数える", () => {
    const [status] = fiveDayStatuses(grants, taken, "2026-12-20");
    expect(status?.takenDays).toBe(2);
    expect(status?.plannedDays).toBe(3);
  });

  it("L-12 AC-E29 取った日と予定を足して5日に足りない時だけ、期限の3か月前から知らせる", () => {
    const [planned] = fiveDayStatuses(grants, taken, "2027-07-01");
    const [short] = fiveDayStatuses(grants, taken.slice(0, 4), "2027-07-01");
    expect(planned?.needsNotice).toBe(false);
    expect(short?.needsNotice).toBe(true);
  });

  it("L-22 AC-E29 管理簿の時季には、今日までに取った日だけを載せる", () => {
    const [row] = leaveLedgerOf(grants, taken, "2026-12-20");
    expect(row?.taken.map(({ date }) => date)).toEqual([
      "2026-11-02",
      "2026-12-20",
    ]);
    expect(row?.takenDays).toBe(2);
  });
});
