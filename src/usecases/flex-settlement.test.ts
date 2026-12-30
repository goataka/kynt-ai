import { describe, expect, it } from "vitest";
import { testEmployees, testWorkStyles } from "../demo/test-data";
import { addDays } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { PunchKind, WorkLocation } from "../domain/punch";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle, WorkStyleRuleError } from "./work-styles";
import { CloseAction, CloseStage } from "../domain/monthly-close";
import {
  changeCloseStage,
  closeStageOf,
  CloseRuleError,
} from "./monthly-close";

/** 要確認の日を残したまま承認や締めで進める時の理由（AC-G19） */
const passReason = "要確認の日は別に確かめた";

/*
 * 清算期間3か月のフレックス。要件 B-08
 * テストの中だけ、E005 の勤務形態を W92（2027年1月から3月を清算期間）にする
 */
const threeMonths: WorkStyle = {
  id: "W92",
  name: "フレックス（3か月）",
  kind: WorkStyleKind.flex,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  flexSettlementMonths: 3,
  flexSettlementStartMonth: "2027-01",
};

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

const jstToUtc = (date: string, time: string) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();

const isWeekday = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6;
};

function datesOf(month: string) {
  const dates: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) {
    dates.push(d);
  }
  return dates;
}

function setup(employee: Partial<Employee> = {}) {
  const context = createTestDependencies("2027-04-05T00:00:00Z");
  const { repositories } = context.dependencies;
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  repositories.workStyles.save(threeMonths);
  testEmployees.forEach((e) => repositories.employees.save(e));
  const target: Employee = {
    ...byId("E005"),
    workStyleId: "W92",
    ...employee,
  };
  repositories.employees.save(target);
  let count = 0;
  /** 平日に、9時から始めて休憩1時間で workHours 時間働く。days を渡すと、初めの days 日だけ */
  const work = (month: string, workHours: number, days?: number) => {
    for (const date of datesOf(month).filter(isWeekday).slice(0, days)) {
      const end = String(9 + workHours + 1).padStart(2, "0");
      for (const [kind, time] of [
        [PunchKind.clockIn, "09:00"],
        [PunchKind.breakStart, "12:00"],
        [PunchKind.breakEnd, "13:00"],
        [PunchKind.clockOut, `${end}:00`],
      ] as const) {
        count += 1;
        repositories.punches.append({
          id: `P${count}`,
          employeeId: target.id,
          kind,
          location: WorkLocation.office,
          punchedAt: jstToUtc(date, time),
        });
      }
    }
  };
  return { ...context, target, work };
}

describe("清算期間3か月のフレックスの勤務表（B-08）", () => {
  it("L-08 AC-B30 1月は週平均50時間を超えた分、2月は0、3月に総枠を超えた残りを法定外にする", () => {
    const { dependencies, target, work } = setup();
    work("2027-01", 11);
    work("2027-02", 8);
    work("2027-03", 8);
    const legal = (month: string) =>
      monthlyTimesheetOf(dependencies, target, month).result
        .legalOvertimeMinutes;
    // 1月：平日21日×11時間 = 13860分。50時間×31÷7 = 13285分を超えた575分
    expect(legal("2027-01")).toBe(575);
    expect(legal("2027-02")).toBe(0);
    // 3月：総労働34500分 − 各月の法定外575分 − 総枠30857分（40時間×90÷7）
    expect(legal("2027-03")).toBe(3068);
    const march = monthlyTimesheetOf(dependencies, target, "2027-03");
    expect(march.flexSettlement?.index).toBe(2);
    expect(march.flexSettlement?.settlement.isLast).toBe(true);
  });

  it("AC-B30 清算期間1か月の人は、今までどおり月の総枠で数える", () => {
    const { dependencies, target, work } = setup({ workStyleId: "W03" });
    work("2027-01", 11);
    const sheet = monthlyTimesheetOf(dependencies, target, "2027-01");
    // 13860 − 10628（40時間×31÷7）
    expect(sheet.result.legalOvertimeMinutes).toBe(3232);
    expect(sheet.flexSettlement).toBeUndefined();
  });

  it("AC-B31 清算期間の途中で退職した人は、退職した月に在籍した期間で清算する", () => {
    const { dependencies, target, work } = setup({ retireDate: "2027-02-28" });
    work("2027-01", 11);
    work("2027-02", 8);
    const february = monthlyTimesheetOf(dependencies, target, "2027-02");
    expect(february.flexSettlement?.settlement.isLast).toBe(true);
    // 総労働23460分 − 1月の法定外575分 − 総枠20228分（40時間×59÷7）
    expect(february.result.legalOvertimeMinutes).toBe(2657);
  });

  it("AC-B31 清算期間の途中で入社した人は、入社した日からの期間で清算する", () => {
    const { dependencies, target, work } = setup({ hireDate: "2027-02-01" });
    work("2027-02", 8);
    work("2027-03", 8);
    const march = monthlyTimesheetOf(dependencies, target, "2027-03");
    // 総労働20640分 − 総枠20228分（40時間×59÷7）
    expect(march.result.legalOvertimeMinutes).toBe(412);
  });

  it("AC-B29 人事は清算期間を3か月にして登録でき、起算の月が無ければ断る", () => {
    const { dependencies } = setup();
    const hr = byId("E002");
    saveWorkStyle(dependencies, hr, { ...threeMonths, id: "W93" });
    expect(
      dependencies.repositories.workStyles.list().find((w) => w.id === "W93")
        ?.flexSettlementMonths,
    ).toBe(3);
    expect(() =>
      saveWorkStyle(dependencies, hr, {
        ...threeMonths,
        id: "W94",
        flexSettlementStartMonth: undefined,
      }),
    ).toThrow(WorkStyleRuleError);
  });

  it("AC-B30 同じ清算期間の後の月が締まっている時は、前の月の締めを解除しない。後の月を先に解除すれば解除できる", () => {
    const { dependencies } = setup();
    const { repositories } = dependencies;
    for (const month of ["2027-01", "2027-03"]) {
      repositories.monthlyCloses.save({
        id: `E005-${month}`,
        employeeId: "E005",
        month,
        stage: CloseStage.closed,
        updatedAt: "2027-04-01T00:00:00.000Z",
        updatedBy: "E002",
      });
    }
    const hr = byId("E002");
    const reopen = (month: string) =>
      changeCloseStage(dependencies, hr, {
        warningsAccepted: true,
        action: CloseAction.reopen,
        employeeId: "E005",
        month,
        reason: "打刻の直し",
      });

    expect(() => reopen("2027-01")).toThrow(CloseRuleError);
    expect(() => reopen("2027-01")).toThrow(/2027-03分）を締めている/);
    expect(closeStageOf(dependencies, "E005", "2027-01")).toBe(
      CloseStage.closed,
    );

    reopen("2027-03");
    reopen("2027-01");
    expect(closeStageOf(dependencies, "E005", "2027-01")).toBe(CloseStage.open);
  });

  it("AC-B30 同じ清算期間の前の月を締めていない時は、後の月を締めない。前の月から順に締めれば締められる", () => {
    const { dependencies } = setup();
    const { repositories } = dependencies;
    const approve = (month: string) =>
      repositories.monthlyCloses.save({
        id: `E005-${month}`,
        employeeId: "E005",
        month,
        stage: CloseStage.approved,
        updatedAt: "2027-04-01T00:00:00.000Z",
        updatedBy: "E003",
      });
    ["2027-01", "2027-02", "2027-03"].forEach(approve);
    const hr = byId("E002");
    const close = (month: string) =>
      changeCloseStage(dependencies, hr, {
        warningsAccepted: true,
        reason: passReason,
        action: CloseAction.close,
        employeeId: "E005",
        month,
      });

    expect(() => close("2027-03")).toThrow(
      /2027-01、2027-02分）を締めていない/,
    );
    expect(closeStageOf(dependencies, "E005", "2027-03")).toBe(
      CloseStage.approved,
    );

    close("2027-01");
    close("2027-02");
    close("2027-03");
    expect(closeStageOf(dependencies, "E005", "2027-03")).toBe(
      CloseStage.closed,
    );
  });
});

describe("L-08 AC-C38 フレックスの総枠までの残り（C-08）", () => {
  it("L-08 AC-C38 清算期間1か月の人は、月の総枠、今までの総労働、残り、超えた時間を出す", () => {
    const { dependencies, target, work } = setup({ workStyleId: "W03" });
    work("2027-01", 8);
    // 平日21日×8時間 = 10080分。総枠 40時間×31÷7 = 10628分
    expect(
      monthlyTimesheetOf(dependencies, target, "2027-01").flexFrame,
    ).toEqual({
      frameMinutes: 10628,
      workedMinutes: 10080,
      remainingMinutes: 548,
      excessMinutes: 0,
    });
  });

  it("L-08 AC-C23 31日の月に150時間働いた人は、総枠177時間8分、残り27時間8分", () => {
    const { dependencies, target, work } = setup({ workStyleId: "W03" });
    work("2027-01", 10, 15);
    expect(
      monthlyTimesheetOf(dependencies, target, "2027-01").flexFrame,
    ).toEqual({
      frameMinutes: 177 * 60 + 8,
      workedMinutes: 150 * 60,
      remainingMinutes: 27 * 60 + 8,
      excessMinutes: 0,
    });
  });

  it("L-08 AC-C24 AC-C38 総枠を超えた時は、残りを0にして超えた時間を出す", () => {
    const { dependencies, target, work } = setup({ workStyleId: "W03" });
    work("2027-01", 11);
    const { flexFrame, result } = monthlyTimesheetOf(
      dependencies,
      target,
      "2027-01",
    );
    expect(flexFrame?.remainingMinutes).toBe(0);
    expect(flexFrame?.excessMinutes).toBe(3232);
    expect(result.legalOvertimeMinutes).toBe(3232);
  });

  it("L-08 AC-C38 清算期間が3か月の人は、期間の総枠と、前の月からの総労働で出す", () => {
    const { dependencies, target, work } = setup();
    work("2027-01", 11);
    work("2027-02", 8);
    // 1月13860分＋2月9600分。総枠 40時間×90÷7 = 30857分
    expect(
      monthlyTimesheetOf(dependencies, target, "2027-02").flexFrame,
    ).toEqual({
      frameMinutes: 30857,
      workedMinutes: 23460,
      remainingMinutes: 7397,
      excessMinutes: 0,
    });
  });

  it("AC-C24 AC-C38 フレックスでない人には出さない", () => {
    const { dependencies, target } = setup({ workStyleId: "W01" });
    expect(
      monthlyTimesheetOf(dependencies, target, "2027-01").flexFrame,
    ).toBeUndefined();
  });
});
