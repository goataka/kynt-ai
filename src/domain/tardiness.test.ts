import { DayType } from "./calendar";
import { PunchKind, type Punch } from "./punch";
import {
  tardinessLabelsOf,
  tardinessOf,
  tardinessWordsOf,
  totalTardiness,
  type TardinessInput,
} from "./tardiness";
import { WorkStyleKind, type WorkStyle } from "./work-style";

/** 日本の時刻で打刻を作る */
const punch = (kind: Punch["kind"], local: string): Punch => ({
  id: `${kind}-${local}`,
  employeeId: "E004",
  kind,
  location: "office",
  punchedAt: new Date(`${local}:00+09:00`).toISOString(),
});

const work = (clockIn: string, clockOut?: string) => [
  punch(PunchKind.clockIn, `2026-12-16T${clockIn}`),
  ...(clockOut ? [punch(PunchKind.clockOut, `2026-12-16T${clockOut}`)] : []),
];

const fixed: WorkStyle = {
  id: "W01",
  name: "固定",
  kind: "fixed",
  scheduledMinutes: 480,
  deemedMinutes: 0,
  startTime: "09:00",
  endTime: "18:00",
  breakMinutes: 60,
};

const base: TardinessInput = {
  date: "2026-12-16",
  dayType: DayType.workday,
  punches: [],
  style: fixed,
  hasShiftPattern: false,
  hasLeave: false,
  today: "2026-12-20",
};
const of = (input: Partial<TardinessInput>) =>
  tardinessOf({ ...base, ...input });

describe("遅刻、早退、欠勤（A-10）", () => {
  it("AC-A01 9:10に出勤すると遅刻10分", () => {
    const day = of({ punches: work("09:10", "18:00") });
    expect(day).toEqual({
      lateMinutes: 10,
      earlyMinutes: 0,
      absent: false,
      noRecord: false,
    });
    expect(tardinessLabelsOf(day)).toEqual(["遅刻10分"]);
    expect(totalTardiness([day])).toMatchObject({
      lateCount: 1,
      lateMinutes: 10,
    });
  });

  it("AC-A01 9:00ちょうどの出勤は遅刻にしない", () => {
    expect(of({ punches: work("09:00", "18:00") }).lateMinutes).toBe(0);
  });

  it("AC-A02 17:30に退勤すると早退30分", () => {
    const day = of({ punches: work("09:00", "17:30") });
    expect(day.earlyMinutes).toBe(30);
    expect(totalTardiness([day])).toMatchObject({
      earlyCount: 1,
      earlyMinutes: 30,
    });
  });

  it("AC-A02 退勤の無い日は早退にしない", () => {
    expect(of({ punches: work("09:00") }).earlyMinutes).toBe(0);
  });

  it("AC-A03 過ぎた出勤日に打刻も休暇も無い日は、記録なしで、欠勤には数えない", () => {
    const day = of({});
    expect(day).toMatchObject({ absent: false, noRecord: true });
    expect(tardinessLabelsOf(day)).toEqual([]);
    expect(totalTardiness([day])).toMatchObject({
      absentDays: 0,
      noRecordDays: 1,
    });
  });

  it("AC-A17 記録なしの日を欠勤と決めると、欠勤に数え、記録なしには数えない", () => {
    const day = of({ decidedAbsent: true });
    expect(day).toMatchObject({ absent: true, noRecord: false });
    expect(totalTardiness([day])).toMatchObject({
      absentDays: 1,
      noRecordDays: 0,
    });
    // 打刻のある日や休暇の日は、欠勤と決めた印があっても欠勤にしない
    expect(of({ decidedAbsent: true, hasLeave: true }).absent).toBe(false);
  });

  it.each([
    ["今日", { today: "2026-12-16" }],
    ["先の日", { today: "2026-12-10" }],
    ["所定休日", { dayType: DayType.scheduledHoliday }],
    ["法定休日", { dayType: DayType.legalHoliday }],
    ["休暇の日", { hasLeave: true }],
  ] as const)("AC-A03 %sは欠勤にしない", (_, input) => {
    expect(of(input)).toMatchObject({ absent: false, noRecord: false });
  });

  it("AC-A14 出勤の打刻が無く退勤だけある日は、欠勤にしない（出勤の打刻漏れ）", () => {
    const day = of({
      punches: [punch(PunchKind.clockOut, "2026-12-16T18:00")],
    });
    expect(day.absent).toBe(false);
    expect(totalTardiness([day]).absentDays).toBe(0);
  });

  it("AC-A04 半日休暇の日は遅刻と早退を判定しない", () => {
    expect(of({ hasLeave: true, punches: work("13:00", "18:00") })).toEqual({
      lateMinutes: 0,
      earlyMinutes: 0,
      absent: false,
      noRecord: false,
    });
  });

  it("AC-A05 シフトの遅番は割り当てた始業で判定する", () => {
    const shift: WorkStyle = {
      ...fixed,
      kind: "shift",
      startTime: "13:00",
      endTime: "22:00",
    };
    expect(
      of({
        style: shift,
        hasShiftPattern: true,
        punches: work("13:05", "22:00"),
      }).lateMinutes,
    ).toBe(5);
  });

  it("AC-A05 夜勤の終業は翌日として早退を測る", () => {
    const night: WorkStyle = {
      ...fixed,
      kind: "shift",
      startTime: "22:00",
      endTime: "07:00",
    };
    const punches = [
      punch(PunchKind.clockIn, "2026-12-16T22:00"),
      punch(PunchKind.clockOut, "2026-12-17T06:00"),
    ];
    expect(of({ style: night, hasShiftPattern: true, punches })).toEqual({
      lateMinutes: 0,
      earlyMinutes: 60,
      absent: false,
      noRecord: false,
    });
  });

  it.each(["variableMonthly", "variableYearly"] as const)(
    "AC-A19 D-103 変形労働時間制（%s）は、割り当てたパターンの始業と終業で判定する",
    (kind) => {
      const style: WorkStyle = {
        ...fixed,
        kind,
        startTime: "10:00",
        endTime: "20:00",
      };
      expect(
        of({ style, hasShiftPattern: true, punches: work("10:20", "19:30") }),
      ).toEqual({
        lateMinutes: 20,
        earlyMinutes: 30,
        absent: false,
        noRecord: false,
      });
      // 割り当ての無い日は休日になり、来ても遅刻にしない
      expect(
        of({
          style: { ...style, startTime: undefined, endTime: undefined },
          dayType: DayType.scheduledHoliday,
          punches: work("10:20", "19:30"),
        }).lateMinutes,
      ).toBe(0);
    },
  );

  it("AC-A05 シフトの割り当てが無い日は、平日でも欠勤にしない", () => {
    const shift: WorkStyle = { ...fixed, kind: "shift" };
    expect(of({ style: shift, hasShiftPattern: false }).absent).toBe(false);
  });

  it("AC-A06 フレックスはコアタイムの始まりで判定する", () => {
    const flex: WorkStyle = {
      ...fixed,
      kind: "flex",
      startTime: undefined,
      endTime: undefined,
      coreStartTime: "11:00",
      coreEndTime: "15:00",
    };
    expect(of({ style: flex, punches: work("11:30", "18:00") })).toEqual({
      lateMinutes: 30,
      earlyMinutes: 0,
      absent: false,
      noRecord: false,
    });
  });

  it.each([
    ["コアタイムの無いフレックス", { kind: "flex" }],
    ["裁量労働", { kind: "discretionary" }],
    ["管理監督者", { kind: "manager" }],
  ] as const)("AC-A06 %sは遅刻と早退を判定しない", (_, change) => {
    const style: WorkStyle = {
      ...fixed,
      ...change,
      startTime: undefined,
      endTime: undefined,
    };
    expect(of({ style, punches: work("11:30", "15:00") })).toEqual({
      lateMinutes: 0,
      earlyMinutes: 0,
      absent: false,
      noRecord: false,
    });
  });

  it("AC-A03 管理監督者は欠勤も判定しない", () => {
    expect(of({ style: { ...fixed, kind: "manager" } }).absent).toBe(false);
  });
});

describe("遅刻と早退の呼び方", () => {
  it("AC-A16 D-070 フレックスの人は、コアタイムに遅れた出勤と、コアタイムの途中の退勤として出し、ほかの人は遅刻と早退のまま", () => {
    const day = {
      lateMinutes: 15,
      earlyMinutes: 424,
      absent: false,
      noRecord: false,
    };
    expect(tardinessLabelsOf(day, WorkStyleKind.flex)).toEqual([
      "コアタイムに遅れて出勤15分",
      "コアタイムの途中で退勤424分",
    ]);
    expect(tardinessLabelsOf(day, WorkStyleKind.fixed)).toEqual([
      "遅刻15分",
      "早退424分",
    ]);
    expect(tardinessWordsOf(WorkStyleKind.flex).early).toBe(
      "コアタイムの途中で退勤",
    );
    expect(tardinessWordsOf(undefined)).toEqual({
      late: "遅刻",
      early: "早退",
    });
  });
});
