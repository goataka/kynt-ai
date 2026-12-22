import {
  StatusItemKind,
  summarizeStatus,
  type PersonStatus,
  unnamedPlace,
} from "./status-summary";

const person = (
  employeeId: string,
  overrides: Partial<PersonStatus> = {},
): PersonStatus => ({
  employeeId,
  name: `試験 ${employeeId}`,
  department: "開発",
  pendingRequests: 0,
  pendingCloses: 0,
  missingClockOutDays: 0,
  unrecordedDays: 0,
  overtimeWarning: false,
  overtimeExceeded: false,
  fiveDaysShort: false,
  healthOver80: false,
  closeStage: "open",
  workingMinutes: 0,
  legalOvertimeMinutes: 0,
  places: [],
  ...overrides,
});

const itemOf = (
  summary: ReturnType<typeof summarizeStatus>,
  kind: StatusItemKind,
) => summary.items.find((i) => i.kind === kind)!;
const idsOf = (people: readonly { employeeId: string }[]) =>
  people.map((p) => p.employeeId);

describe("L-04 L-12 AC-M01 状況の一覧の件数", () => {
  const summary = summarizeStatus([
    person("A", { pendingRequests: 2 }),
    person("B", { missingClockOutDays: 3 }),
    person("C", { overtimeWarning: true }),
    person("D", { fiveDaysShort: true }),
    person("E", { healthOver80: true, overtimeExceeded: true }),
    person("F"),
  ]);

  it("AC-M01 承認待ちは申請の件数で、ほかは当てはまる人の数で出し、当てはまる人が分かる", () => {
    expect(itemOf(summary, "pendingRequests")).toMatchObject({ count: 2 });
    expect(idsOf(itemOf(summary, "pendingRequests").people)).toEqual(["A"]);
    expect(itemOf(summary, "missingClockOut").count).toBe(1);
    expect(idsOf(itemOf(summary, "missingClockOut").people)).toEqual(["B"]);
    expect(idsOf(itemOf(summary, "overtimeWarning").people)).toEqual(["C"]);
    expect(idsOf(itemOf(summary, "fiveDaysShort").people)).toEqual(["D"]);
    expect(idsOf(itemOf(summary, "healthOver80").people)).toEqual(["E"]);
    expect(idsOf(itemOf(summary, "overtimeExceeded").people)).toEqual(["E"]);
  });

  it("AC-M07 打刻漏れだけの人と記録なしだけの人は、それぞれの項目にだけ数える", () => {
    const split = summarizeStatus([
      person("P", { missingClockOutDays: 1 }),
      person("Q", { unrecordedDays: 2 }),
    ]);
    expect(idsOf(itemOf(split, "missingClockOut").people)).toEqual(["P"]);
    expect(idsOf(itemOf(split, "unrecorded").people)).toEqual(["Q"]);
  });

  it("AC-M01 AC-M07 8つの項目をいつも同じ順で出し、当てはまる人がいなければ0にする", () => {
    expect(summary.items.map((i) => i.label)).toEqual([
      "承認待ちの申請",
      "承認待ちの月の確定",
      "打刻漏れ",
      "記録なし",
      "36協定の予告",
      "36協定の上限超過",
      "年5日の不足",
      "月80時間超（週40時間を超えた時間）",
    ]);
    expect(summarizeStatus([person("F")]).items.map((i) => i.count)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("D-009 承認待ちの月の確定は、申請と同じく件数で数える", () => {
    const counted = summarizeStatus([
      person("A", { pendingCloses: 2 }),
      person("B", { pendingCloses: 1 }),
    ]);
    expect(itemOf(counted, "pendingCloses")).toMatchObject({ count: 3 });
    expect(idsOf(itemOf(counted, "pendingCloses").people)).toEqual(["A", "B"]);
  });
});

describe("AC-M01 締めの段階ごとの人数", () => {
  it("AC-M01 未確定、本人が確定、上長が承認、締め済みに分ける", () => {
    const summary = summarizeStatus([
      person("A"),
      person("B", { closeStage: "confirmed" }),
      person("C", { closeStage: "approved" }),
      person("D", { closeStage: "closed" }),
      person("E", { closeStage: "closed" }),
    ]);
    expect(
      summary.stages.map((s) => [s.label, idsOf(s.people)] as const),
    ).toEqual([
      ["未確定", ["A"]],
      ["本人が確定", ["B"]],
      ["上長が承認", ["C"]],
      ["締め済み", ["D", "E"]],
    ]);
  });
});

describe("AC-M03 所属ごとの時間", () => {
  it("AC-M03 所属ごとの実労働と法定外の合計と、1人あたり（1分未満は切り捨て）を出す", () => {
    const summary = summarizeStatus([
      person("A", { workingMinutes: 9600, legalOvertimeMinutes: 600 }),
      person("B", { workingMinutes: 9000, legalOvertimeMinutes: 0 }),
      person("C", { workingMinutes: 10001, legalOvertimeMinutes: 61 }),
      person("D", {
        department: "店舗",
        workingMinutes: 8000,
        legalOvertimeMinutes: 120,
      }),
    ]);
    expect(summary.departments).toEqual([
      {
        department: "開発",
        people: 3,
        workingMinutes: 28601,
        legalOvertimeMinutes: 661,
        averageWorkingMinutes: 9533,
        averageLegalOvertimeMinutes: 220,
      },
      {
        department: "店舗",
        people: 1,
        workingMinutes: 8000,
        legalOvertimeMinutes: 120,
        averageWorkingMinutes: 8000,
        averageLegalOvertimeMinutes: 120,
      },
    ]);
  });

  it("AC-M03 人がいない時は所属を出さない", () => {
    expect(summarizeStatus([]).departments).toEqual([]);
  });
});

describe("AC-M06 勤務先ごとの時間", () => {
  it("勤務先ごとに、働いた人数、出勤日数、実労働を足し、場所の名前なしは最後に出す", () => {
    const summary = summarizeStatus([
      person("E1", {
        places: [
          { place: "渋谷店", days: 3, actualMinutes: 1440 },
          { place: unnamedPlace, days: 1, actualMinutes: 480 },
        ],
      }),
      person("E2", {
        places: [{ place: "渋谷店", days: 2, actualMinutes: 960 }],
      }),
      person("E3", {
        places: [{ place: "新宿店", days: 1, actualMinutes: 300 }],
      }),
    ]);
    expect(summary.places).toEqual([
      { place: "渋谷店", people: 2, days: 5, actualMinutes: 2400 },
      { place: "新宿店", people: 1, days: 1, actualMinutes: 300 },
      { place: unnamedPlace, people: 1, days: 1, actualMinutes: 480 },
    ]);
  });

  it("場所の名前のある日が無ければ、勤務先の表は出さない", () => {
    expect(
      summarizeStatus([
        person("E1", {
          places: [{ place: unnamedPlace, days: 1, actualMinutes: 480 }],
        }),
      ]).places,
    ).toEqual([]);
  });
});
