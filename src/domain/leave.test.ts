import {
  addMonths,
  annualLeaveBalance,
  annualLeaveGrants,
  fiveDayStatuses,
  leaveLedgerOf,
  type TakenLeave,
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
