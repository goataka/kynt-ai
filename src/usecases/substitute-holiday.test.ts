import {
  testEmployees,
  testMonthlyCloses,
  testWorkStyles,
} from "../demo/test-data";
import { DayType } from "../domain/calendar";
import type { PunchKind } from "../domain/punch";
import { RequestKind, RequestStatus } from "../domain/request";
import { DayNote, dayNoteOf } from "../domain/substitute-holiday";
import type { DailyResult } from "../domain/time-calculation";
import { flagsOf, unrecordedLabel } from "../domain/attendance-flags";
import { noTardiness } from "../domain/tardiness";
import { leaveSummaryOf } from "./leave";
import { CloseRuleError } from "./monthly-close";
import {
  decideRequest,
  RequestRuleError,
  submitRequest,
  type SubmitInput,
} from "./requests";
import { pastSwapDayNoteOf } from "./substitute-holiday";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTardinessOf } from "./tardiness";
import { attentionByDateOf, monthlyTimesheetOf } from "./timesheet";

/*
 * 振替休日と代休（D-09）。期待値は docs/design/calculation-foundation-expected.md の D1 から D6
 * E011 は固定時間（1日8時間）で、上長は E008。日曜が法定休日、土曜が所定休日
 */
const employee = testEmployees.find(({ id }) => id === "E011")!;

/** 日本の時刻の YYYY-MM-DD と HH:MM を、UTC の時刻にする */
const jst = (date: string, time: string) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();

function setup(now = jst("2026-12-10", "09:00")) {
  const { dependencies, setNow, store } = createTestDependencies(now);
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  testWorkStyles.forEach((s) => dependencies.repositories.workStyles.save(s));
  testMonthlyCloses.forEach((c) =>
    dependencies.repositories.monthlyCloses.save(c),
  );
  return { dependencies, setNow, store };
}

type Setup = ReturnType<typeof setup>;

/** 9時から18時まで、12時から1時間休んで、8時間働く */
function work({ dependencies }: Setup, date: string, employeeId = employee.id) {
  const punches: [PunchKind, string][] = [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "13:00"],
    ["clockOut", "18:00"],
  ];
  punches.forEach(([kind, time]) =>
    dependencies.repositories.punches.append({
      id: `${employeeId}-${date}-${kind}`,
      employeeId,
      kind,
      location: "office",
      punchedAt: jst(date, time),
    }),
  );
}

const input = (fields: Partial<SubmitInput>): SubmitInput => ({
  applicantId: employee.id,
  kind: RequestKind.holidaySwap,
  targetDate: "2026-12-13",
  reason: "",
  correctedPunch: undefined,
  ...fields,
});

/** 申請した日と承認した日（日本の時刻の9時）を決めて、申請して承認する */
function submitAndApprove(
  context: Setup,
  fields: Partial<SubmitInput>,
  submittedOn: string,
  approvedOn: string,
) {
  context.setNow(jst(submittedOn, "09:00"));
  const request = submitRequest(context.dependencies, input(fields));
  context.setNow(jst(approvedOn, "09:00"));
  decideRequest(context.dependencies, {
    requestId: request.id,
    deciderId: "E008",
    decision: "approved",
    comment: "",
  });
  return request;
}

function timesheetOf(
  { dependencies, setNow }: Setup,
  employeeId = employee.id,
) {
  setNow(jst("2027-01-05", "09:00"));
  const target = testEmployees.find(({ id }) => id === employeeId)!;
  const { result } = monthlyTimesheetOf(dependencies, target, "2026-12");
  const dayOf = (date: string) =>
    result.days.find((d) => d.date === date) as DailyResult;
  const weekOf = (from: string, to: string) =>
    result.days.filter((d) => d.date >= from && d.date <= to);
  return { result, dayOf, weekOf };
}

/** 振替の申請が遅い時の理由。当日か後には申請できず、代休を勧める */
const lateSwapPattern =
  /当日か後には、振替を申請できません。.*代休を申請してください/;

const sumOf = (
  days: readonly DailyResult[],
  pick: (day: DailyResult) => number,
) => days.reduce((total, day) => total + pick(day), 0);

describe("L-16 振替休日（D-09）", () => {
  it("L-16 AC-D08 振替の承認で、元の法定休日が出勤日になり、休みにした水曜が法定休日になる", () => {
    const context = setup();
    submitAndApprove(
      context,
      { swapDate: "2026-12-16" },
      "2026-12-10",
      "2026-12-12",
    );
    [
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-17",
      "2026-12-18",
    ].forEach((date) => work(context, date));

    const { dayOf, weekOf } = timesheetOf(context);
    const week = weekOf("2026-12-13", "2026-12-19");

    expect(dayOf("2026-12-13").dayType).toBe(DayType.workday);
    expect(dayOf("2026-12-13").legalHolidayMinutes).toBe(0);
    expect(dayOf("2026-12-16").dayType).toBe(DayType.legalHoliday);
    expect(sumOf(week, (d) => d.workingMinutes)).toBe(2400);
    expect(sumOf(week, (d) => d.legalOvertimeMinutes)).toBe(0);
  });

  it("L-16 AC-D08 承認されていない振替は区分を変えない", () => {
    const context = setup();
    submitRequest(context.dependencies, input({ swapDate: "2026-12-16" }));
    work(context, "2026-12-13");

    const { dayOf } = timesheetOf(context);

    expect(dayOf("2026-12-13").dayType).toBe(DayType.legalHoliday);
    expect(dayOf("2026-12-13").legalHolidayMinutes).toBe(480);
    expect(dayOf("2026-12-16").dayType).toBe(DayType.workday);
  });

  it("L-16 AC-D09 振り替えた出勤日の時間が週40時間に入る。12/12は法定外480分で、所定休日の時間は0", () => {
    const context = setup();
    submitAndApprove(
      context,
      { targetDate: "2026-12-12", swapDate: "2026-12-18" },
      "2026-12-10",
      "2026-12-11",
    );
    [
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ].forEach((date) => work(context, date));

    const { dayOf } = timesheetOf(context);

    expect(dayOf("2026-12-12")).toMatchObject({
      dayType: DayType.workday,
      legalOvertimeMinutes: 480,
      scheduledHolidayMinutes: 0,
    });
    expect(dayOf("2026-12-18").dayType).toBe(DayType.scheduledHoliday);
  });

  it("L-16 AC-D09 振替が無ければ、12/12は所定休日の時間480分で、法定外は同じ480分", () => {
    const context = setup();
    [
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ].forEach((date) => work(context, date));

    const { dayOf } = timesheetOf(context);

    expect(dayOf("2026-12-12")).toMatchObject({
      dayType: DayType.scheduledHoliday,
      legalOvertimeMinutes: 480,
      scheduledHolidayMinutes: 480,
    });
  });

  it("L-16 AC-D10 元の休日の当日の振替は申請できず、代休を勧める", () => {
    const context = setup(jst("2026-12-13", "08:00"));

    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: "2026-12-16" })),
    ).toThrow(/代休/);
  });

  it("L-16 AC-D10 元の休日の0時を過ぎた承認は断り、代休を勧める", () => {
    const context = setup(jst("2026-12-12", "09:00"));
    const { id } = submitRequest(
      context.dependencies,
      input({ swapDate: "2026-12-16" }),
    );
    context.setNow(jst("2026-12-13", "08:00"));

    expect(() =>
      decideRequest(context.dependencies, {
        requestId: id,
        deciderId: "E008",
        decision: "approved",
        comment: "",
      }),
    ).toThrow(/0時を過ぎた.*代休/);
  });

  it("L-16 AC-D20 休日が日曜だけの会社で、振替で週の休日が無くなる申請は断る", () => {
    const context = setup();
    const { settings } = context.dependencies.repositories;
    settings.save({
      ...settings.get(),
      calendar: {
        legalHolidayWeekday: 0,
        scheduledHolidayWeekdays: [],
        holidays: [],
      },
    });

    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: "2026-12-23" })),
    ).toThrow(/2026-12-13から始まる週に休日が1日も無くなります.*第35条/);
  });

  it("L-16 AC-D20 土曜も休みの会社なら、翌週の出勤日と入れ替えられる", () => {
    const context = setup();

    expect(
      submitRequest(context.dependencies, input({ swapDate: "2026-12-23" }))
        .status,
    ).toBe("pending");
  });

  it("L-16 休日でない日を元の休日にしたり、休日を休みにする日にしたりはできない", () => {
    const context = setup();

    expect(() =>
      submitRequest(
        context.dependencies,
        input({ targetDate: "2026-12-14", swapDate: "2026-12-16" }),
      ),
    ).toThrow(/休日ではありません/);
    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: "2026-12-19" })),
    ).toThrow(/出勤日ではありません/);
    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: undefined })),
    ).toThrow(/休みにする出勤日を入れてください/);
  });

  it("L-16 同じ日を、2件の振替に入れられない", () => {
    const context = setup();
    submitRequest(context.dependencies, input({ swapDate: "2026-12-16" }));

    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: "2026-12-17" })),
    ).toThrow(/ほかの振替/);
  });

  it("AC-D22 休みにする日が締めた月にある振替は申請できない", () => {
    const context = setup();

    expect(() =>
      submitRequest(
        context.dependencies,
        input({ applicantId: "E004", swapDate: "2026-11-30" }),
      ),
    ).toThrow(CloseRuleError);
  });
});

describe("L-16 代休（D-09）", () => {
  /** 12/13（日）の休日出勤8時間を承認し、働く */
  function holidayWork(context: Setup) {
    const source = submitAndApprove(
      context,
      { kind: RequestKind.holidayWork, plannedMinutes: 480 },
      "2026-12-11",
      "2026-12-12",
    );
    work(context, "2026-12-13");
    return source;
  }

  it("L-16 AC-D11 AC-D21 代休を取っても休日出勤の法定休日の時間は残り、代休の日は休み。年休は減らず、印も付かない", () => {
    const context = setup();
    const source = holidayWork(context);
    const before = leaveSummaryOf(context.dependencies, employee, "2026-12-31");
    submitAndApprove(
      context,
      {
        kind: RequestKind.compensatoryLeave,
        targetDate: "2026-12-17",
        sourceRequestId: source.id,
      },
      "2026-12-14",
      "2026-12-15",
    );
    ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-18"].forEach((date) =>
      work(context, date),
    );

    const { dayOf, weekOf } = timesheetOf(context);
    const week = weekOf("2026-12-13", "2026-12-19");
    const after = leaveSummaryOf(context.dependencies, employee, "2026-12-31");
    const requests = context.dependencies.repositories.requests.list();
    const style = testWorkStyles.find(({ id }) => id === "W01")!;

    expect(dayOf("2026-12-13").legalHolidayMinutes).toBe(480);
    expect(dayOf("2026-12-17").workingMinutes).toBe(0);
    expect(sumOf(week, (d) => d.workingMinutes - d.legalHolidayMinutes)).toBe(
      1920,
    );
    expect(sumOf(week, (d) => d.legalOvertimeMinutes)).toBe(0);
    expect(dayNoteOf("2026-12-17", requests)).toBe(DayNote.compensatoryLeave);
    expect(flagsOf(dayOf("2026-12-17"), style, requests, "2027-01-05")).toEqual(
      [],
    );
    expect(after.balance).toEqual(before.balance);
    expect(after.taken).toEqual(before.taken);
  });

  it("L-16 AC-D21 承認された代休の日に打刻が無くても、記録なしにも欠勤にも数えない（D-104）", () => {
    const context = setup();
    const source = holidayWork(context);
    const leave = {
      kind: RequestKind.compensatoryLeave,
      sourceRequestId: source.id,
    } as const;
    submitAndApprove(
      context,
      { ...leave, targetDate: "2026-12-17" },
      "2026-12-14",
      "2026-12-15",
    );
    const attentionOn = (date: string) =>
      attentionByDateOf(context.dependencies, employee, "2026-12").get(date) ??
      [];
    const tardinessOn = (date: string) =>
      monthlyTardinessOf(context.dependencies, employee, "2026-12").days.get(
        date,
      );
    context.setNow(jst("2026-12-21", "09:00"));

    expect(attentionOn("2026-12-17")).toEqual([]);
    expect(tardinessOn("2026-12-17")).toEqual(noTardiness);
    // 欠勤と決めてあった日でも、承認された代休があれば欠勤に数えない
    context.dependencies.repositories.absenceDecisions.save({
      id: "E011:2026-12-17",
      employeeId: employee.id,
      date: "2026-12-17",
      decidedBy: "E008",
      decidedAt: jst("2026-12-18", "09:00"),
    });
    expect(tardinessOn("2026-12-17")).toEqual(noTardiness);
    // 比べる日。代休の無い出勤日は、今までどおり記録なしになる
    expect(attentionOn("2026-12-16")).toEqual([unrecordedLabel]);
    expect(tardinessOn("2026-12-16")).toEqual({
      ...noTardiness,
      noRecord: true,
    });

    // 承認を待つ間は、まだ休んでよい日ではない。欠勤と決めた日は欠勤、決めていなければ記録なし
    const { absenceDecisions, requests } = context.dependencies.repositories;
    const request = requests
      .list()
      .find(({ kind }) => kind === RequestKind.compensatoryLeave)!;
    requests.save({ ...request, status: RequestStatus.pending });
    expect(tardinessOn("2026-12-17")).toEqual({ ...noTardiness, absent: true });
    absenceDecisions.remove("E011:2026-12-17");
    expect(attentionOn("2026-12-17")).toEqual([unrecordedLabel]);
  });

  it("L-16 AC-D12 1つの休日出勤に、代休は1日まで", () => {
    const context = setup();
    const source = holidayWork(context);
    const compensatory = (targetDate: string) =>
      input({
        kind: RequestKind.compensatoryLeave,
        targetDate,
        sourceRequestId: source.id,
      });
    submitRequest(context.dependencies, compensatory("2026-12-17"));

    expect(() =>
      submitRequest(context.dependencies, compensatory("2026-12-18")),
    ).toThrow(/もう代休/);
  });

  it("L-16 AC-D12 元の休日出勤が無いか、まだ承認されていない代休は申請できない", () => {
    const context = setup();
    const pending = submitRequest(
      context.dependencies,
      input({ kind: RequestKind.holidayWork, plannedMinutes: 480 }),
    );

    [undefined, pending.id].forEach((sourceRequestId) =>
      expect(() =>
        submitRequest(
          context.dependencies,
          input({
            kind: RequestKind.compensatoryLeave,
            targetDate: "2026-12-17",
            sourceRequestId,
          }),
        ),
      ).toThrow(/承認された休日出勤の申請を選んでください/),
    );
  });

  it("L-16 代休は出勤日に取る", () => {
    const context = setup();
    const source = holidayWork(context);

    expect(() =>
      submitRequest(
        context.dependencies,
        input({
          kind: RequestKind.compensatoryLeave,
          targetDate: "2026-12-19",
          sourceRequestId: source.id,
        }),
      ),
    ).toThrow(RequestRuleError);
  });
});

describe("振替と代休の基準の条件（受け入れ確認3の補強）", () => {
  /** E011 の月を締めた記録を入れる */
  const close = ({ dependencies }: Setup, month: string) =>
    dependencies.repositories.monthlyCloses.save({
      id: `E011-${month}`,
      employeeId: "E011",
      month,
      stage: "closed",
      updatedAt: jst("2026-12-10", "09:00"),
      updatedBy: "E002",
    });

  it("L-16 AC-D10 元の休日の後の日にも、振替は申請できず、代休を勧める", () => {
    const context = setup(jst("2026-12-14", "09:00"));

    expect(() =>
      submitRequest(context.dependencies, input({ swapDate: "2026-12-16" })),
    ).toThrow(lateSwapPattern);
  });

  it("L-16 AC-D22 元の休日が締めた月にある振替は申請できず、理由を出す", () => {
    const context = setup();
    close(context, "2026-12");

    expect(() =>
      submitRequest(
        context.dependencies,
        input({ targetDate: "2026-12-27", swapDate: "2027-01-06" }),
      ),
    ).toThrow("2026-12-27は締めた月に入るので、変えられません。");
  });

  it("L-16 AC-D22 代休の日が締めた月にある代休は申請できず、理由を出す", () => {
    const context = setup();
    const source = submitAndApprove(
      context,
      { kind: RequestKind.holidayWork, plannedMinutes: 480 },
      "2026-12-11",
      "2026-12-12",
    );
    close(context, "2026-12");

    expect(() =>
      submitRequest(
        context.dependencies,
        input({
          kind: RequestKind.compensatoryLeave,
          targetDate: "2026-12-17",
          sourceRequestId: source.id,
        }),
      ),
    ).toThrow("2026-12-17は締めた月に入るので、変えられません。");
  });

  it("L-16 AC-D22 申請の後に休みにする日の月が締められたら、振替は承認できない", () => {
    const context = setup();
    const { id } = submitRequest(
      context.dependencies,
      input({ targetDate: "2027-01-03", swapDate: "2026-12-24" }),
    );
    close(context, "2026-12");

    expect(() =>
      decideRequest(context.dependencies, {
        requestId: id,
        deciderId: "E008",
        decision: "approved",
        comment: "",
      }),
    ).toThrow(CloseRuleError);
    expect(
      context.dependencies.repositories.requests.list().find((r) => r.id === id)
        ?.status,
    ).toBe("pending");
  });
});

/*
 * 休みにする日に今日か過ぎた日を選べる（オーナーの答え 2026-12-14「今のまま選べる」）
 * 今日は12月10日（木）。元の休日は13日（日、法定休日）か12日（土、所定休日）
 */
describe("L-16 休みにする日が今日か過ぎた日の振替（AC-D23）", () => {
  it("L-16 AC-D23 休みにする日が今日か過ぎた日なら、その日が元の休日の区分になり、働いた時間はその休日の労働になると説明する。明日からは説明しない", () => {
    const { dependencies } = setup();
    const noteOf = (swapDate: string, targetDate = "2026-12-13") =>
      pastSwapDayNoteOf(dependencies, {
        applicantId: employee.id,
        targetDate,
        swapDate,
      });

    expect(noteOf("2026-12-09")).toBe(
      "休みにする日（2026-12-09）は今日か過ぎた日です。承認されると、この日は法定休日になり、この日に働いた時間は法定休日の労働として数えます。",
    );
    expect(noteOf("2026-12-10")).toMatch(/2026-12-10）は今日か過ぎた日です/);
    expect(noteOf("2026-12-10", "2026-12-12")).toMatch(
      /この日は所定休日になり、この日に働いた時間は所定休日の労働/,
    );
    expect(noteOf("2026-12-11")).toBeUndefined();
    expect(noteOf("")).toBeUndefined();
  });

  it("L-16 AC-D23 過ぎた日を休みにする振替も申請と承認ができ、その日に働いた8時間は法定休日の時間になる（第35条）", () => {
    const context = setup();
    work(context, "2026-12-09");
    submitAndApprove(
      context,
      { swapDate: "2026-12-09" },
      "2026-12-10",
      "2026-12-11",
    );

    const { dayOf } = timesheetOf(context);

    expect(dayOf("2026-12-09")).toMatchObject({
      dayType: DayType.legalHoliday,
      legalHolidayMinutes: 480,
      legalOvertimeMinutes: 0,
    });
    expect(dayOf("2026-12-13").dayType).toBe(DayType.workday);
  });
});
