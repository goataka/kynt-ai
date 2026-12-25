import {
  agreementMonthsUntil,
  agreementProblemsOf,
  agreementValidityOf,
  defaultOvertimeAgreement,
  excessForHealthOf,
  forecastAlertOf,
  monthEndForecastOf,
  OvertimeAlertKind,
  overtimeStatusOf,
  type MonthlyOvertime,
  type OvertimeAgreement,
} from "./overtime-agreement";

const h = 60;
const month = (
  value: string,
  overtimeHours: number,
  holidayHours = 0,
  workingHours = 0,
): MonthlyOvertime => ({
  month: value,
  legalOvertimeMinutes: overtimeHours * h,
  legalHolidayMinutes: holidayHours * h,
  workingMinutes: workingHours * h,
});
const withoutSpecial: OvertimeAgreement = {
  ...defaultOvertimeAgreement,
  specialClause: undefined,
};
const kindsOf = (
  agreement: OvertimeAgreement,
  value: string,
  history: readonly MonthlyOvertime[],
) => overtimeStatusOf(agreement, value, history).alerts.map((a) => a.kind);

describe("agreementMonthsUntil", () => {
  it.each([
    [
      "2026-12",
      4,
      [
        "2026-04",
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
        "2026-12",
      ],
    ],
    [
      "2027-02",
      4,
      [
        "2026-04",
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
        "2026-12",
        "2027-01",
        "2027-02",
      ],
    ],
    ["2027-04", 4, ["2027-04"]],
    [
      "2026-12",
      1,
      [
        "2026-01",
        "2026-02",
        "2026-03",
        "2026-04",
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
        "2026-12",
      ],
    ],
  ] as const)("%s、起算月%i", (value, start, expected) => {
    expect(agreementMonthsUntil(value, start)).toEqual(expected);
  });
});

describe("L-04 月45時間と年360時間", () => {
  it("L-04 AC-F33 予告の割合を70%にすると、月の時間外が31時間30分で予告し、月末の見込みの文も70%で出す", () => {
    const early = { ...withoutSpecial, warningPercent: 70 };
    expect(kindsOf(early, "2026-12", [month("2026-12", 31)])).toEqual([]);
    expect(
      kindsOf(early, "2026-12", [
        { ...month("2026-12", 31), legalOvertimeMinutes: 31 * h + 30 },
      ]),
    ).toEqual([OvertimeAlertKind.monthlyNear]);
    expect(
      forecastAlertOf(early, "2026-12", 10 * h, 32 * h)?.message,
    ).toContain("上限の7割に届きます");
    expect(
      forecastAlertOf(
        { ...withoutSpecial, warningPercent: 85 },
        "2026-12",
        10 * h,
        39 * h,
      )?.message,
    ).toContain("上限の85%に届きます");
  });

  it("AC-F33 予告の割合は50から95%の整数で、無い時は8割", () => {
    expect(
      agreementProblemsOf({ ...withoutSpecial, warningPercent: 50 }),
    ).toEqual([]);
    [49, 96, 82.5, Number.NaN].forEach((warningPercent) =>
      expect(
        agreementProblemsOf({ ...withoutSpecial, warningPercent }),
        String(warningPercent),
      ).toEqual(["予告の割合は50から95%の整数です。"]),
    );
    expect(kindsOf(withoutSpecial, "2026-12", [month("2026-12", 35)])).toEqual(
      [],
    );
  });

  it("AC-F01 月の時間外が36時間に達すると予告する", () => {
    expect(kindsOf(withoutSpecial, "2026-12", [month("2026-12", 35)])).toEqual(
      [],
    );
    expect(kindsOf(withoutSpecial, "2026-12", [month("2026-12", 36)])).toEqual([
      OvertimeAlertKind.monthlyNear,
    ]);
  });

  it("AC-F02 月45時間を超えると上限超過として知らせる", () => {
    const status = overtimeStatusOf(withoutSpecial, "2026-12", [
      month("2026-12", 45),
    ]);
    expect(status.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.monthlyNear,
    ]);
    const over = overtimeStatusOf(withoutSpecial, "2026-12", [
      { ...month("2026-12", 45), legalOvertimeMinutes: 45 * h + 1 },
    ]);
    expect(over.alerts).toEqual([
      expect.objectContaining({
        kind: OvertimeAlertKind.monthlyOver,
        level: "exceeded",
      }),
    ]);
  });

  it("休日労働は月45時間に数えない", () => {
    expect(
      kindsOf(withoutSpecial, "2026-12", [month("2026-12", 30, 20)]),
    ).toEqual([]);
  });

  it("AC-F03 対象期間の時間外が288時間に達すると、年360時間の予告をする", () => {
    const history = [
      ...[
        "2026-04",
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
      ].map((m) => month(m, 32)),
      month("2026-12", 32),
    ];
    const status = overtimeStatusOf(withoutSpecial, "2026-12", history);
    expect(status.yearlyMinutes).toBe(288 * h);
    expect(status.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.yearlyNear,
    ]);
  });

  it("起算月より前の月は年に数えない", () => {
    const status = overtimeStatusOf(withoutSpecial, "2026-04", [
      month("2026-03", 40),
      month("2026-04", 10),
    ]);
    expect(status.yearlyMinutes).toBe(10 * h);
  });
});

describe("L-05 特別条項と、休日労働を含む上限", () => {
  it("AC-F04 時間外と法定休日の合計が80時間に達すると、月100時間未満の予告をする", () => {
    const kinds = kindsOf(defaultOvertimeAgreement, "2026-12", [
      month("2026-12", 60, 20),
    ]);
    expect(kinds).toContain(OvertimeAlertKind.withHolidayNear);
    expect(kinds).not.toContain(OvertimeAlertKind.withHolidayOver);
  });

  it("合計が100時間に達すると、特別条項が無くても上限超過", () => {
    expect(
      kindsOf(withoutSpecial, "2026-12", [month("2026-12", 45, 55)]),
    ).toContain(OvertimeAlertKind.withHolidayOver);
  });

  it("AC-F05 2から6か月の平均が80時間を超えると上限超過", () => {
    const status = overtimeStatusOf(defaultOvertimeAgreement, "2026-12", [
      month("2026-11", 70, 10),
      month("2026-12", 70, 11),
    ]);
    expect(status.maxAverageMinutes).toBe(80 * h + 30);
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.averageOver,
    );
  });

  it("平均が80時間ちょうどなら上限超過にしない", () => {
    expect(
      kindsOf(defaultOvertimeAgreement, "2026-12", [
        month("2026-11", 70, 10),
        month("2026-12", 70, 10),
      ]),
    ).not.toContain(OvertimeAlertKind.averageOver);
  });

  it("AC-F06 月45時間を超えた月が、対象期間で7回目になると上限超過", () => {
    const six = [
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
    ].map((m) => month(m, 46));
    expect(kindsOf(defaultOvertimeAgreement, "2026-09", six)).not.toContain(
      OvertimeAlertKind.specialMonthsOver,
    );
    const status = overtimeStatusOf(defaultOvertimeAgreement, "2026-10", [
      ...six,
      month("2026-10", 46),
    ]);
    expect(status.monthsOverLimit).toBe(7);
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.specialMonthsOver,
    );
  });

  it("AC-F20 D-010 月45時間を超えた月が、対象期間で6回に達すると予告し、5回では出さない。7回目は予告でなく上限超過", () => {
    const months = [
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
    ].map((m) => month(m, 46));
    expect(
      kindsOf(defaultOvertimeAgreement, "2026-08", months.slice(0, 5)),
    ).not.toContain(OvertimeAlertKind.specialMonthsNear);
    // 6回目の月のあとも、残りの月の間は予告を出し続ける
    const afterSix = [...months.slice(0, 6), month("2026-10", 30)];
    for (const [until, history] of [
      ["2026-09", months.slice(0, 6)],
      ["2026-10", afterSix],
    ] as const) {
      const status = overtimeStatusOf(defaultOvertimeAgreement, until, history);
      expect(status.alerts).toContainEqual(
        expect.objectContaining({
          kind: OvertimeAlertKind.specialMonthsNear,
          level: "warning",
          message:
            "月の上限を超えた月が、対象期間で6回になりました。年6回までのため、対象期間の残りの月は、月45時間を超えられません。",
        }),
      );
    }
    const seven = kindsOf(defaultOvertimeAgreement, "2026-10", months);
    expect(seven).toContain(OvertimeAlertKind.specialMonthsOver);
    expect(seven).not.toContain(OvertimeAlertKind.specialMonthsNear);
  });

  it("特別条項の年720時間を超えると上限超過", () => {
    const history = agreementMonthsUntil("2027-03", 4).map((m) => month(m, 61));
    expect(kindsOf(defaultOvertimeAgreement, "2027-03", history)).toContain(
      OvertimeAlertKind.specialYearlyOver,
    );
  });
});

describe("L-04、L-05 境界の基準", () => {
  it("AC-F08 月45時間は法定外だけで数え、100時間未満と平均は法定休日を足して数える", () => {
    const status = overtimeStatusOf(defaultOvertimeAgreement, "2026-12", [
      month("2026-12", 40, 10),
    ]);
    expect(status.monthlyMinutes).toBe(40 * h);
    expect(status.withHolidayMinutes).toBe(50 * h);
    expect(status.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.monthlyNear,
    ]);
  });

  it.each([
    [false, { ...month("2026-12", 45, 54), legalHolidayMinutes: 54 * h + 59 }],
    [true, month("2026-12", 45, 55)],
  ])(
    "AC-F09 合計が99時間59分は上限内、100時間ちょうどは上限超過（%s）",
    (over, value) => {
      const kinds = kindsOf(defaultOvertimeAgreement, "2026-12", [value]);
      expect(kinds.includes(OvertimeAlertKind.withHolidayOver)).toBe(over);
    },
  );

  it("AC-F05 L-05 2か月の平均が80時間以内でも、3から6か月のどれかの平均が80時間を超えると上限超過。7か月前の月は数えない", () => {
    const at = (history: readonly MonthlyOvertime[]) =>
      overtimeStatusOf(defaultOvertimeAgreement, "2026-12", history);
    // 7月から12月の6か月の合計は481時間で、平均は80時間を超える。2から5か月の平均は80時間以内
    const sixMonths = [
      month("2026-07", 81, 0),
      month("2026-08", 80),
      month("2026-09", 80),
      month("2026-10", 80),
      month("2026-11", 80),
      month("2026-12", 80),
    ];
    const status = at(sixMonths);
    expect(status.maxAverageMinutes).toBe(Math.floor((481 * h) / 6));
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.averageOver,
    );
    // 81時間の月が7か月前（6月）なら、平均には入れない
    expect(
      at([month("2026-06", 81), ...sixMonths.slice(1)]).alerts.map(
        (a) => a.kind,
      ),
    ).not.toContain(OvertimeAlertKind.averageOver);
  });

  it("AC-F10 2か月の平均が80時間ちょうどは上限内、1分でも超えると上限超過", () => {
    const at = (minutes: number) =>
      kindsOf(defaultOvertimeAgreement, "2026-12", [
        month("2026-11", 70, 10),
        { ...month("2026-12", 70, 10), legalHolidayMinutes: minutes },
      ]).includes(OvertimeAlertKind.averageOver);
    expect(at(10 * h)).toBe(false);
    expect(at(10 * h + 1)).toBe(true);
  });

  it("AC-F11 平均は36協定の起算月をまたいでも続けて数える", () => {
    const status = overtimeStatusOf(defaultOvertimeAgreement, "2026-04", [
      month("2026-03", 80, 10),
      month("2026-04", 65, 10),
    ]);
    expect(status.maxAverageMinutes).toBe(82 * h + 30);
    expect(status.yearlyMinutes).toBe(65 * h);
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.averageOver,
    );
  });

  it("AC-F12 特別条項の人は、年360時間を超えても上限超過にせず、576時間で予告する", () => {
    const before = [
      ...["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].map(
        (m) => month(m, 50),
      ),
      month("2026-10", 30),
      month("2026-11", 30),
    ];
    const december = overtimeStatusOf(defaultOvertimeAgreement, "2026-12", [
      ...before,
      month("2026-12", 36),
    ]);
    expect(december.yearlyMinutes).toBe(396 * h);
    // 4月から9月の6回で月45時間を超えているので、年6回に達した予告も出る（AC-F20）
    expect(december.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.monthlyNear,
      OvertimeAlertKind.specialMonthsNear,
    ]);
    const later = overtimeStatusOf(defaultOvertimeAgreement, "2027-03", [
      ...before,
      month("2026-12", 45),
      month("2027-01", 45),
      month("2027-02", 45),
      month("2027-03", 81),
    ]);
    expect(later.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.specialYearlyNear,
    );
    expect(later.alerts.map((a) => a.kind)).not.toContain(
      OvertimeAlertKind.yearlyOver,
    );
  });
});

describe("協定の値の確かめ", () => {
  it("法令の上限いっぱいなら問題は無い", () => {
    expect(agreementProblemsOf(defaultOvertimeAgreement)).toEqual([]);
  });

  it("法令の上限を超える値は登録できない", () => {
    expect(
      agreementProblemsOf({
        startMonth: 13,
        monthlyLimitMinutes: 46 * h,
        yearlyLimitMinutes: 361 * h,
        specialClause: {
          yearlyLimitMinutes: 721 * h,
          monthlyWithHolidayCapMinutes: 101 * h,
          monthsPerYear: 7,
        },
      }),
    ).toHaveLength(6);
  });
});

describe("L-41 AC-F07 月80時間を超えた時間", () => {
  it("総労働時間から、暦日数を7で割って40時間を掛けた時間を引く", () => {
    // 31日の月の枠は177時間8分
    expect(excessForHealthOf(month("2026-12", 0, 0, 258))).toBe(
      258 * h - Math.floor((40 * h * 31) / 7),
    );
    expect(excessForHealthOf(month("2026-12", 0, 0, 100))).toBe(0);
  });

  it("L-41 AC-F07 締め日が20日なら、枠は締めの期間の日数で出す。2027年3月分は2月21日から3月20日の28日で160時間", () => {
    // 暦月の31日（177時間8分）で数えると72時間52分になり、80時間を超えたことを知らせ損なう
    expect(excessForHealthOf(month("2027-03", 0, 0, 250), 20)).toBe(90 * h);
    expect(excessForHealthOf(month("2027-03", 0, 0, 250))).toBe(
      250 * h - Math.floor((40 * h * 31) / 7),
    );
  });

  it("L-41 AC-F18 実際に働いた時間があれば、みなし時間ではなくそれで数える。無い時（移行した月）は労働時間で数える", () => {
    // 20日締めの2027年3月分の枠は160時間。みなし時間では180時間で20時間、実際は250時間で90時間
    const discretionary = {
      ...month("2027-03", 0, 0, 180),
      actualMinutes: 250 * h,
    };
    expect(excessForHealthOf(discretionary, 20)).toBe(90 * h);
    expect(excessForHealthOf(month("2027-03", 0, 0, 180), 20)).toBe(20 * h);
  });
});

describe("L-04 月末の法定外の見込み（F-07）", () => {
  it("L-04 AC-F15 出勤日20日の月で10日が過ぎ、法定外24時間なら見込みは48時間", () => {
    expect(
      monthEndForecastOf({
        totalWorkdays: 20,
        elapsedWorkdays: 10,
        overtimeMinutes: 24 * h,
      }),
    ).toBe(48 * h);
  });

  it("AC-F15 過ぎた出勤日が0の時は見込みを出さない", () => {
    expect(
      monthEndForecastOf({
        totalWorkdays: 20,
        elapsedWorkdays: 0,
        overtimeMinutes: 0,
      }),
    ).toBeUndefined();
  });

  it("フレックスは総労働を伸ばし、総枠を超える分を見込みにする", () => {
    expect(
      monthEndForecastOf({
        totalWorkdays: 20,
        elapsedWorkdays: 10,
        overtimeMinutes: 0,
        flex: { workingMinutes: 95 * h, frameMinutes: 177 * h + 8 },
      }),
    ).toBe(190 * h - (177 * h + 8));
  });

  it("L-04 AC-F15 見込みが月45時間を超えると予告する", () => {
    expect(
      forecastAlertOf(defaultOvertimeAgreement, "2026-12", 24 * h, 48 * h),
    ).toMatchObject({
      kind: OvertimeAlertKind.monthlyForecast,
      level: "warning",
      message:
        "2026-12の時間外は、今のペースだと月末に48時間になる見込みで、月45時間の上限を超えそうです。",
    });
  });

  it("AC-F15 見込みが上限の8割から上限までなら、8割に届くと予告する", () => {
    expect(
      forecastAlertOf(defaultOvertimeAgreement, "2026-12", 20 * h, 40 * h)
        ?.message,
    ).toContain("上限の8割に届きます");
  });

  it("AC-F16 見込みが月の上限の8割に届かないと知らせない", () => {
    expect(
      forecastAlertOf(defaultOvertimeAgreement, "2026-12", 10 * h, 35 * h + 59),
    ).toBeUndefined();
  });

  it("今の時間で上限を超えている時は、見込みの予告を出さない", () => {
    expect(
      forecastAlertOf(defaultOvertimeAgreement, "2026-12", 46 * h, 60 * h),
    ).toBeUndefined();
  });

  it("今の時間で8割に届き、見込みが上限の内なら、見込みの予告を重ねない", () => {
    expect(
      forecastAlertOf(defaultOvertimeAgreement, "2026-12", 37 * h, 44 * h),
    ).toBeUndefined();
  });
});

describe("overtimeStatusOf 自動車の運転の業務", () => {
  // 4月から12月まで、毎月90時間の時間外と20時間の休日労働。合計810時間
  const heavy = agreementMonthsUntil("2026-12", 4).map((m) => month(m, 90, 20));
  const driverKinds = (history: readonly MonthlyOvertime[]) =>
    overtimeStatusOf(
      defaultOvertimeAgreement,
      "2026-12",
      history,
      true,
    ).alerts.map((a) => a.kind);

  it("AC-F22 L-52 運転の業務の人は、年960時間までと、休日を含む月100時間、平均80時間、年6か月を見ない", () => {
    const kinds = driverKinds(heavy);
    expect(kinds).toContain(OvertimeAlertKind.specialYearlyNear);
    expect(kinds).not.toContain(OvertimeAlertKind.specialYearlyOver);
    expect(kinds).not.toContain(OvertimeAlertKind.withHolidayOver);
    expect(kinds).not.toContain(OvertimeAlertKind.withHolidayNear);
    expect(kinds).not.toContain(OvertimeAlertKind.averageOver);
    expect(kinds).not.toContain(OvertimeAlertKind.specialMonthsOver);
    // 同じ時間でも、運転の業務でない人はそれぞれの上限を超える
    const general = kindsOf(defaultOvertimeAgreement, "2026-12", heavy);
    expect(general).toEqual(
      expect.arrayContaining([
        OvertimeAlertKind.specialYearlyOver,
        OvertimeAlertKind.withHolidayOver,
        OvertimeAlertKind.averageOver,
        OvertimeAlertKind.specialMonthsOver,
      ]),
    );
  });

  it("AC-F22 L-52 運転の業務の人の時間外が年960時間を超えると上限超過にする", () => {
    const history = agreementMonthsUntil("2026-12", 4).map((m) =>
      month(m, m === "2026-12" ? 161 : 100),
    );
    const status = overtimeStatusOf(
      defaultOvertimeAgreement,
      "2026-12",
      history,
      true,
    );
    expect(status.yearlyMinutes).toBe(961 * h);
    expect(
      status.alerts.find((a) => a.kind === "specialYearlyOver")?.message,
    ).toBe(
      "対象期間の時間外が961時間で、特別条項の年960時間の上限を超えました。",
    );
  });

  it("AC-F22 L-52 運転の業務の人の月の超過の知らせには、年6か月の回数を出さない", () => {
    const message = overtimeStatusOf(
      defaultOvertimeAgreement,
      "2026-12",
      [month("2026-12", 46)],
      true,
    ).alerts.find((a) => a.kind === OvertimeAlertKind.monthlyOver)?.message;
    expect(message).toBe(
      "2026-12の時間外が46時間で、月45時間の上限を超えました。",
    );
  });

  it("AC-F22 L-52 特別条項の無い協定では、運転の業務の人も月45時間と年360時間で見る", () => {
    const status = overtimeStatusOf(
      withoutSpecial,
      "2026-12",
      [month("2026-12", 46)],
      true,
    );
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.monthlyOver,
    );
  });
});

describe("運転の業務の人の、協定で決めた年の上限（F-15）", () => {
  const driverAgreement = (hours: number): OvertimeAgreement => ({
    ...defaultOvertimeAgreement,
    specialClause: {
      ...defaultOvertimeAgreement.specialClause!,
      driverYearlyLimitMinutes: hours * h,
    },
  });

  it("AC-F35 L-52 協定で900時間と決めると、運転の業務の人は900時間で上限超過、720時間で予告にする", () => {
    const history = agreementMonthsUntil("2026-12", 4).map((m) =>
      month(m, m === "2026-12" ? 101 : 100),
    );
    const status = overtimeStatusOf(
      driverAgreement(900),
      "2026-12",
      history,
      true,
    );
    expect(status.yearlyMinutes).toBe(901 * h);
    expect(
      status.alerts.find((a) => a.kind === "specialYearlyOver")?.message,
    ).toBe(
      "対象期間の時間外が901時間で、特別条項の年900時間の上限を超えました。",
    );
    const near = overtimeStatusOf(
      driverAgreement(900),
      "2026-12",
      agreementMonthsUntil("2026-12", 4).map((m) => month(m, 80)),
      true,
    ).alerts.map((a) => a.kind);
    expect(near).toContain(OvertimeAlertKind.specialYearlyNear);
  });

  it("AC-F35 L-52 運転の業務の人の年の上限は960時間までで、超える値は登録できない。運転の業務でない人には使わない", () => {
    expect(agreementProblemsOf(driverAgreement(960))).toEqual([]);
    expect(agreementProblemsOf(driverAgreement(961))).toEqual([
      "運転の業務の人の特別条項の年の上限は、960時間までです。",
    ]);
    const general = overtimeStatusOf(
      driverAgreement(900),
      "2026-12",
      [month("2026-12", 46)],
      false,
    );
    expect(general.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.monthlyOver,
    );
  });
});

describe("36協定の有効期間（F-12）", () => {
  it("AC-F28 有効期間は始まりと終わりの両方を入れ、終わりは始まりより後にする。入れない協定も登録できる", () => {
    const base = defaultOvertimeAgreement;
    expect(agreementProblemsOf(base)).toEqual([]);
    expect(
      agreementProblemsOf({
        ...base,
        validFrom: "2026-04-01",
        validTo: "2027-03-31",
      }),
    ).toEqual([]);
    expect(agreementProblemsOf({ ...base, validFrom: "2026-04-01" })).toEqual([
      "有効期間は、始まりと終わりの両方を入れてください。",
    ]);
    expect(
      agreementProblemsOf({
        ...base,
        validFrom: "2027-04-01",
        validTo: "2026-03-31",
      }),
    ).toEqual(["有効期間の終わりは、始まりより後にしてください。"]);
  });

  it("AC-F29 切れる日の30日前から予告し、切れた次の日から切れたと出す", () => {
    const agreement = {
      ...defaultOvertimeAgreement,
      validFrom: "2026-04-01",
      validTo: "2027-03-31",
    };
    expect(agreementValidityOf(agreement, "2027-02-28")).toBeUndefined();
    expect(agreementValidityOf(agreement, "2027-03-01")).toEqual({
      kind: "expiring",
      validTo: "2027-03-31",
      daysLeft: 30,
    });
    expect(agreementValidityOf(agreement, "2027-03-31")).toMatchObject({
      kind: "expiring",
      daysLeft: 0,
    });
    expect(agreementValidityOf(agreement, "2027-04-01")).toEqual({
      kind: "expired",
      validTo: "2027-03-31",
    });
    // 期間の入っていない協定は、入れるよう知らせる（AC-F42、D-068）
    expect(agreementValidityOf(defaultOvertimeAgreement, "2027-04-01")).toEqual(
      { kind: "missing" },
    );
  });
});

describe("overtimeStatusOf 建設の災害の復旧と復興の業務", () => {
  // 4月から12月まで、毎月90時間の時間外と20時間の休日労働。合計810時間
  const heavy = agreementMonthsUntil("2026-12", 4).map((m) => month(m, 90, 20));
  const kindsWith = (
    target: string,
    history: readonly MonthlyOvertime[],
    isDisasterMonth: (m: string) => boolean,
  ) =>
    overtimeStatusOf(
      defaultOvertimeAgreement,
      target,
      history,
      false,
      isDisasterMonth,
    ).alerts.map((a) => a.kind);

  it("AC-F34 L-53 災害の復旧と復興の業務の月は、休日を含む月100時間と平均80時間を見ず、特別条項の年720時間と年6か月は見る", () => {
    const kinds = kindsWith("2026-12", heavy, () => true);

    expect(kinds).not.toContain(OvertimeAlertKind.withHolidayOver);
    expect(kinds).not.toContain(OvertimeAlertKind.withHolidayNear);
    expect(kinds).not.toContain(OvertimeAlertKind.averageOver);
    expect(kinds).toEqual(
      expect.arrayContaining([
        OvertimeAlertKind.specialYearlyOver,
        OvertimeAlertKind.specialMonthsOver,
      ]),
    );
  });

  it("AC-F34 L-53 業務の期間の前の月は、今までどおり休日を含む月100時間と平均80時間を知らせる", () => {
    // 業務は12月から。11月の判定は期間の前
    const kinds = kindsWith("2026-11", heavy, (m) => m >= "2026-12");

    expect(kinds).toEqual(
      expect.arrayContaining([
        OvertimeAlertKind.withHolidayOver,
        OvertimeAlertKind.averageOver,
      ]),
    );
  });

  it("AC-F34 L-53 業務の期間の後の月は、休日を含む月100時間を見る。平均80時間は、平均に入る月に業務の月がある時は見ない", () => {
    // 業務は11月だけ。12月の判定は期間の後
    const isDisasterMonth = (m: string) => m === "2026-11";
    const after = kindsWith("2026-12", heavy, isDisasterMonth);
    expect(after).toContain(OvertimeAlertKind.withHolidayOver);
    expect(after).not.toContain(OvertimeAlertKind.averageOver);

    // 平均に業務の月が入らない月は、平均80時間を見る
    const later = [
      ...heavy,
      month("2027-01", 90, 20),
      month("2027-02", 90, 20),
    ];
    const kinds = overtimeStatusOf(
      defaultOvertimeAgreement,
      "2027-02",
      later,
      false,
      (m) => m === "2026-12",
    ).alerts.map((a) => a.kind);
    // 2か月の平均（2027-01と02）は業務の月を含まないので見る
    expect(kinds).toContain(OvertimeAlertKind.averageOver);
  });
});

describe("副業や兼業の相手の会社の時間の申告（C-11）", () => {
  it("AC-C37 L-56: 自社で時間外と休日労働が70時間でも、相手の会社の申告30時間を足して月100時間未満の上限を超える", () => {
    const history = [
      { ...month("2026-12", 60, 10), otherEmployerMinutes: 30 * h },
    ];
    const status = overtimeStatusOf(
      defaultOvertimeAgreement,
      "2026-12",
      history,
    );
    expect(status.withHolidayMinutes).toBe(100 * h);
    expect(status.alerts.map((a) => a.message)).toContain(
      "2026-12の時間外と休日労働の合計が100時間（ほかの会社の申告30時間を含む）で、月100時間未満の上限を超えました。",
    );
    expect(status.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.withHolidayOver,
    );
  });

  it("AC-C37 L-56: 2か月の平均80時間も、相手の会社の申告を足して見る。月の上限と年の上限には足さない", () => {
    const history = [
      { ...month("2026-11", 40), otherEmployerMinutes: 45 * h },
      { ...month("2026-12", 40), otherEmployerMinutes: 45 * h },
    ];
    const status = overtimeStatusOf(
      defaultOvertimeAgreement,
      "2026-12",
      history,
    );
    expect(status.maxAverageMinutes).toBe(85 * h);
    expect(status.monthlyMinutes).toBe(40 * h);
    const kinds = status.alerts.map((a) => a.kind);
    expect(kinds).toContain(OvertimeAlertKind.averageOver);
    expect(kinds).not.toContain(OvertimeAlertKind.monthlyOver);
  });
});
