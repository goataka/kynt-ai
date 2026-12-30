import { loadTestData, testDataMonthEnd } from "../demo/test-data";
import { CloseAction } from "../domain/monthly-close";
import { workStyleKindLabels } from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { changeCloseStage } from "./monthly-close";
import { StorageFullError } from "../data/collection-store";
import {
  exportPayrollCsv,
  formatPayrollMinutes,
  payrollColumns,
  type PayrollRow,
  PayrollRuleError,
  PayrollTimeFormat,
  payrollCsvFileOf,
  payrollMonthStateOf,
  payrollRowsOf,
  payrollTotalOf,
  payrollValueOf,
  toPayrollCsv,
  closedPayrollChangesOf,
} from "./payroll";
import {
  saveClosedPayrollExportOnly,
  saveClosingDay,
  savePayrollLayout,
  SettingsRuleError,
} from "./settings";
import {
  PremiumWageRuleError,
  premiumWageRowsOf,
  recordHourlyWage,
} from "./premium-wage";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";

/** 要確認の日を残したまま承認や締めで進める時の理由（AC-G19） */
const passReason = "要確認の日は別に確かめた";

async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  // 2027年より後の時点を試す時も、2026年12月の日付のまま読み込む。D-014
  await loadTestData(
    store,
    new Date(now < testDataMonthEnd ? now : testDataMonthEnd),
  );
  return dependencies;
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

describe("L-20 給与向けのCSV 要件 G-03", () => {
  it("L-20 AC-G04 AC-G13 列は決めた24列で、時間は分の整数", async () => {
    const dependencies = await setup();
    const csv = toPayrollCsv(
      payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
    );
    const [header, ...lines] = csv.replace("﻿", "").split("\r\n");

    expect(csv.startsWith("﻿")).toBe(true);
    expect(header).toBe(
      "従業員番号,氏名,対象月,出勤日数,実労働,所定外,法定外,うち60時間超,深夜,法定休日,所定休日,有休取得日数,労働時間,所属,勤務形態,勤務形態の種類,遅刻回数,遅刻の時間,早退回数,早退の時間,欠勤日数,オンコールの待機日数,有休の時間単位の時間数,記録なし日数",
    );
    const e004 = lines.find((line) => line.startsWith("E004,"))!;
    const { result } = monthlyTimesheetOf(
      dependencies,
      find(dependencies, "E004"),
      "2026-12",
    );
    expect(e004.split(",").slice(2, 11)).toEqual(
      [
        "2026-12",
        result.workDays,
        result.actualMinutes,
        result.scheduledExcessMinutes,
        result.legalOvertimeMinutes,
        result.overSixtyHoursMinutes,
        result.nightMinutes,
        result.legalHolidayMinutes,
        result.scheduledHolidayMinutes,
      ].map(String),
    );
    expect(
      lines
        .filter((line) => line !== "")
        .every((line) =>
          line
            .split(",")
            .slice(3, 11)
            .every((cell) => /^\d+$/.test(cell)),
        ),
    ).toBe(true);
  });

  it("L-20 AC-G04 最後の列の労働時間は、裁量労働の人はみなし時間で数え、ほかの人は実労働と同じ。前の12列は変えない", async () => {
    const dependencies = await setup();
    const csv = toPayrollCsv(
      payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
    );
    const lines = csv.replace("﻿", "").split("\r\n").slice(1);
    const cellsOf = (id: string) =>
      lines.find((line) => line.startsWith(`${id},`))!.split(",");
    const resultOf = (id: string) =>
      monthlyTimesheetOf(dependencies, find(dependencies, id), "2026-12")
        .result;

    // E006 は裁量労働（みなし9時間）
    const discretionary = resultOf("E006");
    expect(discretionary.workingMinutes).not.toBe(discretionary.actualMinutes);
    expect(cellsOf("E006")[4]).toBe(String(discretionary.actualMinutes));
    expect(cellsOf("E006")[12]).toBe(String(discretionary.workingMinutes));
    // E004 は固定時間
    expect(cellsOf("E004")[12]).toBe(cellsOf("E004")[4]);
    expect(cellsOf("E004")[12]).toBe(String(resultOf("E004").actualMinutes));
    expect(
      lines
        .filter((line) => line !== "")
        .every((line) => /^\d+$/.test(line.split(",")[12] ?? "")),
    ).toBe(true);
  });

  it("G-08 AC-G13 労働時間の後に、所属、その月の勤務形態の名前、勤務形態の種類の列を出す", async () => {
    const dependencies = await setup();
    const row = payrollRowsOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    ).find((r) => r.employeeId === "E004")!;
    expect([row.department, row.workStyleName, row.workStyleKind]).toEqual([
      "開発",
      "固定時間",
      workStyleKindLabels.fixed,
    ]);
    const line = toPayrollCsv([row]).replace("\uFEFF", "").split("\r\n")[1]!;
    expect(line.split(",").slice(13, 16)).toEqual([
      "開発",
      "固定時間",
      workStyleKindLabels.fixed,
    ]);
  });

  it("有休取得日数は、半休を0.5日として数える", async () => {
    const dependencies = await setup();
    const rows = payrollRowsOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    );
    expect(rows.find((r) => r.employeeId === "E007")?.annualLeaveDays).toBe(1);
  });

  it("従業員は給与向けの集計を出せない", async () => {
    const dependencies = await setup();
    expect(() =>
      payrollRowsOf(dependencies, find(dependencies, "E004"), "2026-12"),
    ).toThrow(PayrollRuleError);
  });

  it("引用符やカンマを含む値は引用符で囲む", () => {
    const csv = toPayrollCsv([
      {
        employeeId: "X1",
        name: '試し, "太郎"',
        month: "2026-12",
        workDays: 0,
        actualMinutes: 0,
        scheduledExcessMinutes: 0,
        legalOvertimeMinutes: 0,
        overSixtyHoursMinutes: 0,
        nightMinutes: 0,
        legalHolidayMinutes: 0,
        scheduledHolidayMinutes: 0,
        annualLeaveDays: 0,
        workingMinutes: 0,
        department: "",
        workStyleName: "",
        workStyleKind: "",
        lateCount: 0,
        lateMinutes: 0,
        earlyCount: 0,
        earlyMinutes: 0,
        absentDays: 0,
        noRecordDays: 0,
        onCallDays: 0,
        annualLeaveHours: 0,
      },
    ]);
    expect(csv).toContain('X1,"試し, ""太郎""",2026-12');
  });
});

describe("L-20 AC-G11 給与向けのCSVの時間の形", () => {
  it("L-20 AC-G11 時間の小数は小数第2位までで、端数は切り上げ、少なく出さない", () => {
    expect(formatPayrollMinutes(450, PayrollTimeFormat.decimalHours)).toBe(
      "7.50",
    );
    expect(formatPayrollMinutes(0, PayrollTimeFormat.decimalHours)).toBe(
      "0.00",
    );
    expect(formatPayrollMinutes(1, PayrollTimeFormat.decimalHours)).toBe(
      "0.02",
    );
    expect(formatPayrollMinutes(20, PayrollTimeFormat.decimalHours)).toBe(
      "0.34",
    );
    expect(formatPayrollMinutes(60, PayrollTimeFormat.decimalHours)).toBe(
      "1.00",
    );
    for (let minutes = 0; minutes <= 6000; minutes += 1) {
      const hours = Number(
        formatPayrollMinutes(minutes, PayrollTimeFormat.decimalHours),
      );
      expect(hours * 60).toBeGreaterThanOrEqual(minutes - 1e-9);
      expect(hours * 60 - minutes).toBeLessThan(0.6);
    }
  });

  it("L-20 AC-G11 時:分は、分を2桁にし、時間は24を超えても繰り上げない", () => {
    expect(formatPayrollMinutes(450, PayrollTimeFormat.hoursMinutes)).toBe(
      "7:30",
    );
    expect(formatPayrollMinutes(5, PayrollTimeFormat.hoursMinutes)).toBe(
      "0:05",
    );
    expect(formatPayrollMinutes(10_000, PayrollTimeFormat.hoursMinutes)).toBe(
      "166:40",
    );
  });

  it("L-20 AC-G11 選んだ形は時間の列だけに使い、日数の列と列の並びは変えない。ファイル名に形の目印が付く", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    const rows = payrollRowsOf(dependencies, hr, "2026-12");
    const minutesCsv = toPayrollCsv(rows);
    expect(toPayrollCsv(rows, PayrollTimeFormat.minutes)).toBe(minutesCsv);
    const toLines = (csv: string) =>
      csv
        .replace("\uFEFF", "")
        .split("\r\n")
        .filter((line) => line !== "")
        .map((line) => line.split(","));
    const [header, ...minuteLines] = toLines(minutesCsv);
    for (const format of [
      PayrollTimeFormat.decimalHours,
      PayrollTimeFormat.hoursMinutes,
    ]) {
      const [formatHeader, ...lines] = toLines(toPayrollCsv(rows, format));
      expect(formatHeader).toEqual(header);
      expect(lines).toHaveLength(minuteLines.length);
      lines.forEach((cells, i) => {
        const minuteCells = minuteLines[i] ?? [];
        payrollColumns.forEach(([, key], column) => {
          const minuteCell = minuteCells[column] ?? "";
          const expected = key.endsWith("Minutes")
            ? String(
                formatPayrollMinutes(
                  Number(minuteCell),
                  format,
                  key === "lateMinutes" || key === "earlyMinutes",
                ),
              )
            : minuteCell;
          expect(cells[column]).toBe(expected);
        });
      });
    }
    const fileOf = (timeFormat: PayrollTimeFormat) =>
      payrollCsvFileOf(dependencies, hr, "2026-12", {
        unconfirmedAccepted: true,
        timeFormat,
      }).fileName;
    expect(fileOf(PayrollTimeFormat.minutes)).toBe(
      "kynt-ai-payroll-2026-12-未確定.csv",
    );
    expect(fileOf(PayrollTimeFormat.decimalHours)).toBe(
      "kynt-ai-payroll-2026-12-未確定-時間の小数.csv",
    );
    expect(fileOf(PayrollTimeFormat.hoursMinutes)).toBe(
      "kynt-ai-payroll-2026-12-未確定-時分.csv",
    );
  });
});

describe("L-20 AC-G08 AC-G09 給与向けのCSVの確かさ", () => {
  const closeAll = (dependencies: Dependencies, month: string) => {
    const e002 = find(dependencies, "E002");
    payrollRowsOf(dependencies, e002, month).forEach(({ employeeId }) => {
      const run = (actorId: string, action: CloseAction) =>
        changeCloseStage(dependencies, find(dependencies, actorId), {
          warningsAccepted: true,
          reason: passReason,
          action,
          employeeId,
          month,
        });
      const managerOf = find(dependencies, employeeId).managerId;
      run(employeeId, CloseAction.confirm);
      run(
        managerOf !== undefined && managerOf !== employeeId
          ? managerOf
          : "E002",
        CloseAction.approve,
      );
      run("E002", CloseAction.close);
    });
  };

  it("L-20 AC-G23 締めた時に給与向けの集計を残し、締めた月は後で計算が変わっても締めた時の値で出す。解除すると今の計算に戻る", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    closeAll(dependencies, "2026-12");
    const before = payrollRowsOf(dependencies, e002, "2026-12").find(
      (r) => r.employeeId === "E009",
    )!;
    expect(
      dependencies.repositories.monthlyCloses.find("E009", "2026-12")?.payroll,
    ).toMatchObject({ onCallDays: before.onCallDays });

    // 締めた後の版で計算や元の記録が変わったとみなす（締めた月は画面からは変えられないため、記録を直に足す）
    dependencies.repositories.onCallDuties.save({
      id: "E009:2026-12-06",
      employeeId: "E009",
      date: "2026-12-06",
    });
    const after = payrollRowsOf(dependencies, e002, "2026-12").find(
      (r) => r.employeeId === "E009",
    )!;
    expect(after).toEqual(before);
    expect(
      closedPayrollChangesOf(
        dependencies,
        find(dependencies, "E009"),
        "2026-12",
      ),
    ).toEqual(["オンコールの待機日数"]);

    changeCloseStage(dependencies, e002, {
      warningsAccepted: true,
      reason: "締めた後に分かった待機を足すため",
      action: CloseAction.reopen,
      employeeId: "E009",
      month: "2026-12",
    });
    expect(
      payrollRowsOf(dependencies, e002, "2026-12").find(
        (r) => r.employeeId === "E009",
      )!.onCallDays,
    ).toBe(before.onCallDays + 1);
  });

  it("L-20 AC-G08 締めていない人がいる月は、その人を示し、未確定のまま書き出すと確かめた時だけ出して、ファイル名に未確定を付ける", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    const rows = payrollRowsOf(dependencies, e002, "2026-12");

    expect(
      payrollMonthStateOf(dependencies, "2026-12", rows).openEmployeeIds,
    ).toHaveLength(rows.length);
    expect(() => payrollCsvFileOf(dependencies, e002, "2026-12")).toThrow(
      "未確定のまま書き出すことを確かめてから",
    );
    expect(
      payrollCsvFileOf(dependencies, e002, "2026-12", {
        unconfirmedAccepted: true,
      }).fileName,
    ).toBe("kynt-ai-payroll-2026-12-未確定.csv");
  });

  it("AC-G14 全員を締めた月だけ書き出す決まりにすると、確かめても未確定の月は出さず、全員を締めた月は出す", async () => {
    const dependencies = await setup("2027-01-05T03:00:00Z");
    const e002 = find(dependencies, "E002");
    saveClosedPayrollExportOnly(dependencies, e002, true, {
      reason: "給与の締めの統制",
    });

    expect(() =>
      payrollCsvFileOf(dependencies, e002, "2026-12", {
        unconfirmedAccepted: true,
      }),
    ).toThrow("全員を締めた月だけ給与向けのCSVを書き出す決まりです");
    closeAll(dependencies, "2026-12");
    expect(payrollCsvFileOf(dependencies, e002, "2026-12").fileName).toBe(
      "kynt-ai-payroll-2026-12.csv",
    );
  });

  it("AC-G14 I-07 書き出しの決まりは人事・労務とシステム管理者だけが変えられ、会社のルールの変更として監査ログに残る", async () => {
    const dependencies = await setup();
    expect(() =>
      saveClosedPayrollExportOnly(
        dependencies,
        find(dependencies, "E004"),
        true,
      ),
    ).toThrow(SettingsRuleError);

    saveClosedPayrollExportOnly(
      dependencies,
      find(dependencies, "E002"),
      true,
      {
        reason: "給与の締めの統制",
      },
    );

    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.before, log.after]).toEqual([
      "payrollExportRuleChanged",
      "未確定でも確かめて書き出せる",
      "全員を締めた月だけ書き出す",
    ]);
    expect(log.reason).toContain("給与の締めの統制");
    // 同じ値のまま決めても、何も変えず監査ログも残さない
    const count = dependencies.repositories.auditLogs.list().length;
    expect(
      saveClosedPayrollExportOnly(
        dependencies,
        find(dependencies, "E002"),
        true,
      ),
    ).toBe(false);
    expect(dependencies.repositories.auditLogs.list()).toHaveLength(count);
    expect(
      dependencies.repositories.settings.get().closedPayrollExportOnly,
    ).toBe(true);
  });

  it("L-20 AC-G08 全員を締めた月は、未確定を付けない", async () => {
    const dependencies = await setup("2027-01-05T03:00:00Z");
    closeAll(dependencies, "2026-12");
    const file = payrollCsvFileOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    );
    expect(file.fileName).toBe("kynt-ai-payroll-2026-12.csv");
    expect(file.content).toContain("E004");
  });

  it("L-20 AC-G08 I-01 未確定のまま書き出すと、誰が、どの月を、締めていない人が何人いる状態で書き出したかを監査ログに残す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    const open = payrollMonthStateOf(
      dependencies,
      "2026-12",
      payrollRowsOf(dependencies, e002, "2026-12"),
    ).openEmployeeIds;
    const logsBefore = dependencies.repositories.auditLogs.list().length;

    const file = exportPayrollCsv(dependencies, e002, "2026-12", {
      unconfirmedAccepted: true,
    });

    expect(file).toMatchObject({
      fileName: "kynt-ai-payroll-2026-12-未確定.csv",
      recorded: true,
    });
    const logs = dependencies.repositories.auditLogs.list();
    expect(logs).toHaveLength(logsBefore + 1);
    expect(logs.at(-1)).toMatchObject({
      actorId: "E002",
      actorRoles: e002.roles,
      action: "payroll.exportUnconfirmed",
      targetId: "2026-12",
      detail: `2026-12分を、締めていない人が${open.length}人（${open.join("、")}）いる未確定のまま書き出した`,
    });
  });

  it("L-20 AC-G08 確かめずに書き出そうとして断った時と、全員を締めた月は、未確定の書き出しの記録を残さない", async () => {
    const dependencies = await setup("2027-01-05T03:00:00Z");
    const e002 = find(dependencies, "E002");
    const exported = () =>
      dependencies.repositories.auditLogs
        .list()
        .filter((log) => log.action === "payroll.exportUnconfirmed");

    expect(() => exportPayrollCsv(dependencies, e002, "2026-12")).toThrow(
      PayrollRuleError,
    );
    closeAll(dependencies, "2026-12");
    expect(exportPayrollCsv(dependencies, e002, "2026-12")).toMatchObject({
      fileName: "kynt-ai-payroll-2026-12.csv",
      recorded: true,
    });
    expect(exported()).toEqual([]);
  });

  it("L-20 AC-G08 AC-K14 保存の容量がいっぱいでも未確定のまま書き出せ、記録を残せなかったことを返す", async () => {
    const dependencies = await setup();
    const full: Dependencies = {
      ...dependencies,
      repositories: {
        ...dependencies.repositories,
        auditLogs: {
          ...dependencies.repositories.auditLogs,
          append: () => {
            throw new StorageFullError();
          },
        },
      },
    };

    const file = exportPayrollCsv(full, find(full, "E002"), "2026-12", {
      unconfirmedAccepted: true,
    });

    expect(file.recorded).toBe(false);
    expect(file.content).toContain("E004");
  });

  it("L-20 AC-G09 使い始める前の月は、打刻が無いのでCSVを出さず、理由を出す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    // E011 の11月は移行した月の合計で、36協定では30時間の時間外として数える
    expect(
      payrollMonthStateOf(
        dependencies,
        "2026-11",
        payrollRowsOf(dependencies, e002, "2026-11"),
      ).beforeStart,
    ).toBe(true);
    expect(() => payrollCsvFileOf(dependencies, e002, "2026-11")).toThrow(
      /使い始めた日（2026-12-01）より前の月/,
    );
    expect(() =>
      payrollCsvFileOf(dependencies, e002, "2026-12", {
        unconfirmedAccepted: true,
      }),
    ).not.toThrow();
  });

  it("L-20 AC-G09 使い始めた日が集計期間の途中にある月は、その日より前が入っていないことを示す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    changeCloseStage(dependencies, e002, {
      warningsAccepted: true,
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });
    saveClosingDay(dependencies, e002, 20);
    const state = payrollMonthStateOf(
      dependencies,
      "2026-12",
      payrollRowsOf(dependencies, e002, "2026-12"),
    );
    expect(state.beforeStart).toBe(false);
    expect(state.partlyBeforeStart).toBe(true);
  });
});

describe("締め日 要件 G-04", () => {
  it("AC-G05 20日締めにすると、11月21日から12月20日を12月分として集計し、監査ログに残る", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    // 締めた月があると締め日は変えられないので、試しのデータの E004 の11月の締めを先に解除する
    changeCloseStage(dependencies, e002, {
      warningsAccepted: true,
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });
    saveClosingDay(dependencies, e002, 20);

    const { period, result } = monthlyTimesheetOf(
      dependencies,
      find(dependencies, "E004"),
      "2026-12",
    );
    expect(period).toEqual({ first: "2026-11-21", last: "2026-12-20" });
    expect(result.days[0]?.date).toBe("2026-11-21");
    expect(result.days.at(-1)?.date).toBe("2026-12-20");
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      actorId: "E002",
      action: "closingDayChanged",
      detail: "20日",
    });
  });

  it("従業員は締め日を決められず、29日も決められない", async () => {
    const dependencies = await setup();
    expect(() =>
      saveClosingDay(dependencies, find(dependencies, "E004"), 20),
    ).toThrow(SettingsRuleError);
    expect(() =>
      saveClosingDay(dependencies, find(dependencies, "E002"), 29),
    ).toThrow(SettingsRuleError);
  });
});

describe("AC-A07 遅刻と早退の時間の小数", () => {
  it("AC-A07 L-61: 控除の元になる遅刻と早退の時間は、時間の小数で切り捨てる。働いた時間の列は切り上げのまま", () => {
    expect(formatPayrollMinutes(55, PayrollTimeFormat.decimalHours, true)).toBe(
      "0.91",
    );
    expect(formatPayrollMinutes(55, PayrollTimeFormat.decimalHours)).toBe(
      "0.92",
    );
  });
});

describe("給与向けのCSVの列の並びと見出し 要件 G-05", () => {
  it("AC-G16 会社で決めた列の並びと見出しで書き出し、決めていない時と初めの形に戻した時は初めの形で書き出す", async () => {
    const dependencies = await setup("2027-01-05T03:00:00Z");
    const e002 = find(dependencies, "E002");
    const accepted = { unconfirmedAccepted: true };
    const header = () =>
      payrollCsvFileOf(dependencies, e002, "2026-12", accepted)
        .content.split("\r\n")[0]!
        .replace(/^\uFEFF/, "");
    expect(header()).toBe(payrollColumns.map(([label]) => label).join(","));

    savePayrollLayout(
      dependencies,
      e002,
      [
        { key: "employeeId", label: " 社員コード " },
        { key: "legalOvertimeMinutes", label: "普通残業" },
        { key: "nightMinutes", label: "深夜残業" },
      ],
      { reason: "給与ソフトの取り込みに合わせる" },
    );
    expect(header()).toBe("社員コード,普通残業,深夜残業");
    const rows = payrollRowsOf(dependencies, e002, "2026-12");
    const firstLine = payrollCsvFileOf(
      dependencies,
      e002,
      "2026-12",
      accepted,
    ).content.split("\r\n")[1];
    expect(firstLine).toBe(
      [
        rows[0]!.employeeId,
        rows[0]!.legalOvertimeMinutes,
        rows[0]!.nightMinutes,
      ].join(","),
    );

    savePayrollLayout(dependencies, e002, undefined);
    expect(header()).toBe(payrollColumns.map(([label]) => label).join(","));
  });

  it("AC-G16 I-07 列の並びと見出しは人事・労務、給与の担当、システム管理者だけが決められ、正しくない形は保存せず、変えた時だけ監査ログに残る", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    const layout = [{ key: "employeeId", label: "社員コード" }];
    expect(() =>
      savePayrollLayout(dependencies, find(dependencies, "E004"), layout),
    ).toThrow(SettingsRuleError);
    for (const [bad, message] of [
      [[], "1列以上"],
      [[{ key: "salary", label: "給与" }], "知らない列"],
      [
        [
          { key: "employeeId", label: "A" },
          { key: "employeeId", label: "B" },
        ],
        "同じ列を2回",
      ],
      [[{ key: "employeeId", label: "  " }], "見出しを入れて"],
      [[{ key: "employeeId", label: "あ".repeat(31) }], "30文字まで"],
      [[{ key: "employeeId", label: 'a"b' }], "改行と"],
      [
        [
          { key: "employeeId", label: "番号" },
          { key: "name", label: "番号" },
        ],
        "同じ見出しを2回",
      ],
    ] as const) {
      expect(() => savePayrollLayout(dependencies, e002, bad)).toThrow(message);
    }
    expect(
      dependencies.repositories.settings.get().payrollLayout,
    ).toBeUndefined();

    expect(
      savePayrollLayout(dependencies, e002, layout, {
        reason: "給与ソフトの取り込みに合わせる",
      }),
    ).toBe(true);
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.before, log.after]).toEqual([
      "payrollLayoutChanged",
      "初めの形",
      "社員コード（従業員番号）",
    ]);
    expect(log.reason).toContain("給与ソフトの取り込みに合わせる");
    const count = dependencies.repositories.auditLogs.list().length;
    expect(savePayrollLayout(dependencies, e002, layout)).toBe(false);
    expect(dependencies.repositories.auditLogs.list()).toHaveLength(count);
  });
});

describe("給与の担当 要件 K-32", () => {
  it("AC-K67 給与の担当は、給与向けの集計を見て書き出し、列の並びを決められる", async () => {
    const dependencies = await setup();
    const e030 = find(dependencies, "E030");

    expect(payrollRowsOf(dependencies, e030, "2026-12").length).toBeGreaterThan(
      0,
    );
    expect(
      exportPayrollCsv(dependencies, e030, "2026-12", {
        unconfirmedAccepted: true,
      }).fileName,
    ).toContain("2026-12");
    expect(
      savePayrollLayout(dependencies, e030, [
        { key: "employeeId", label: "社員コード" },
      ]),
    ).toBe(true);
  });

  it("AC-K67 給与の担当は、月を締めることも、締め日と書き出しの決まりと賃金を変えることもできず、割増の分は見られる", async () => {
    const dependencies = await setup();
    const e030 = find(dependencies, "E030");

    expect(() =>
      changeCloseStage(dependencies, e030, {
        warningsAccepted: true,
        reason: passReason,
        action: CloseAction.close,
        employeeId: "E004",
        month: "2026-12",
      }),
    ).toThrow();
    expect(() => saveClosingDay(dependencies, e030, 20)).toThrow(
      SettingsRuleError,
    );
    expect(() => saveClosedPayrollExportOnly(dependencies, e030, true)).toThrow(
      SettingsRuleError,
    );
    expect(() => recordHourlyWage(dependencies, e030, "E004", 2000)).toThrow(
      PremiumWageRuleError,
    );
    expect(
      premiumWageRowsOf(dependencies, e030, "2026-12").length,
    ).toBeGreaterThan(0);
  });
});

describe("オンコールの待機日数（B-11）", () => {
  it("L-64 AC-B38 給与向けのCSVの最後の列に、その月の分の待機の日数を出す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    dependencies.repositories.onCallDuties.save({
      id: "E009:2026-12-05",
      employeeId: "E009",
      date: "2026-12-05",
    });
    dependencies.repositories.onCallDuties.save({
      id: "E009:2026-11-30",
      employeeId: "E009",
      date: "2026-11-30",
    });
    const rows = payrollRowsOf(dependencies, e002, "2026-12");
    expect(rows.find((r) => r.employeeId === "E009")!.onCallDays).toBe(1);
    expect(rows.find((r) => r.employeeId === "E004")!.onCallDays).toBe(0);
  });
});

describe("異動の所属 要件 H-06", () => {
  it("AC-H21 給与向けの集計の所属は、その月の分の最後の日の所属で、異動の適用日を過ぎた月から新しい所属になる", async () => {
    const dependencies = await setup();
    const { employees } = dependencies.repositories;
    employees.save({
      ...find(dependencies, "E009"),
      transfer: {
        effectiveDate: "2026-12-10",
        department: "開発",
        managerId: "E003",
      },
    });
    const departmentIn = (month: string) =>
      payrollRowsOf(dependencies, find(dependencies, "E002"), month).find(
        (r) => r.employeeId === "E009",
      )?.department;

    expect(departmentIn("2026-11")).toBe("店舗");
    expect(departmentIn("2026-12")).toBe("開発");
  });
});

describe("AC-G32 給与向けの集計の合計", () => {
  it.each(Object.values(PayrollTimeFormat))(
    "どの列も、CSVの同じ列を1人ずつ足した数と同じになる（%s）",
    async (format) => {
      const dependencies = await setup();
      const rows = payrollRowsOf(
        dependencies,
        find(dependencies, "E002"),
        "2026-12",
      );
      const minutesOf = (value: string | number) => {
        const [hours, minutes] = String(value).split(":");
        return minutes === undefined
          ? Number(value)
          : Number(hours) * 60 + Number(minutes);
      };
      let compared = 0;
      for (const [label, key] of payrollColumns) {
        const total = payrollTotalOf(rows, key, format);
        if (typeof rows[0]?.[key] !== "number") {
          expect(total, label).toBeUndefined();
          continue;
        }
        const added = rows.reduce(
          (n, row) => n + minutesOf(payrollValueOf(row, key, format)),
          0,
        );
        expect(minutesOf(total!), label).toBeCloseTo(added, 5);
        if (added > 0) compared += 1;
      }
      expect(compared).toBeGreaterThan(5);
    },
  );

  it("0.5日ずつの有休と、端数を切り上げた時間の小数も、誤差なく足す", () => {
    const row = { annualLeaveDays: 0.1, actualMinutes: 1 } as PayrollRow;
    const rows = [row, row, row];
    expect(payrollTotalOf(rows, "annualLeaveDays")).toBe(0.3);
    // 1分は0.02時間に切り上がるので、3人で0.06。合計の3分を直に直した0.05ではない
    expect(
      payrollTotalOf(rows, "actualMinutes", PayrollTimeFormat.decimalHours),
    ).toBe("0.06");
    expect(
      payrollTotalOf(rows, "actualMinutes", PayrollTimeFormat.hoursMinutes),
    ).toBe("0:03");
  });
});
