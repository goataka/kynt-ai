import { loadTestData } from "../demo/test-data";
import { unrecordedLabel } from "../domain/attendance-flags";
import { approverIdsFor } from "../domain/approval";
import {
  CloseAction,
  CloseStage,
  monthlyCloseIdOf,
} from "../domain/monthly-close";
import {
  AbsenceDecisionError,
  canDecideAbsence,
  setAbsenceDecision,
} from "./absence-decision";
import type { Dependencies } from "./dependencies";
import { payrollRowsOf, toPayrollCsv } from "./payroll";
import { changeCloseStage } from "./monthly-close";
import { monthlyTardinessOf } from "./tardiness";
import { attentionByDateOf } from "./timesheet";
import { createTestDependencies } from "./test-dependencies";

const now = "2026-12-25T03:00:00Z";

async function setup() {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;
const rowOf = (dependencies: Dependencies, id: string, month = "2026-12") =>
  payrollRowsOf(dependencies, find(dependencies, "E002"), month).find(
    (row) => row.employeeId === id,
  )!;
/** E010 の2026-12の記録なしの日のうち、最初の日 */
const firstNoRecordDay = (dependencies: Dependencies) =>
  [
    ...monthlyTardinessOf(dependencies, find(dependencies, "E010"), "2026-12")
      .days,
  ].find(([, day]) => day.noRecord)![0];

describe("記録なしと欠勤を分ける（新-77、A-10）", () => {
  it("AC-A17 記録なしの日は欠勤日数に入れず、本人が欠勤と決めた日だけを欠勤日数に入れる", async () => {
    const dependencies = await setup();
    const e010 = find(dependencies, "E010");
    const before = rowOf(dependencies, "E010");
    expect(before.absentDays).toBe(0);
    expect(before.noRecordDays).toBeGreaterThan(0);
    const date = firstNoRecordDay(dependencies);

    setAbsenceDecision(dependencies, e010, {
      employeeId: "E010",
      date,
      absent: true,
    });

    const after = rowOf(dependencies, "E010");
    expect(after.absentDays).toBe(1);
    expect(after.noRecordDays).toBe(before.noRecordDays - 1);
    // 決めた日は、記録なしの要確認にしない
    expect(
      attentionByDateOf(dependencies, e010, "2026-12").get(date) ?? [],
    ).not.toContain(unrecordedLabel);
    expect(
      dependencies.repositories.absenceDecisions.listByEmployee("E010"),
    ).toEqual([
      {
        id: `E010:${date}`,
        employeeId: "E010",
        date,
        decidedBy: "E010",
        decidedAt: new Date(now).toISOString(),
      },
    ]);
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      actorId: "E010",
      action: "absence.decide",
      targetId: "E010",
      detail: date,
      before: "記録なし",
      after: "欠勤",
    });

    setAbsenceDecision(dependencies, e010, {
      employeeId: "E010",
      date,
      absent: false,
    });
    expect(rowOf(dependencies, "E010")).toMatchObject({
      absentDays: 0,
      noRecordDays: before.noRecordDays,
    });
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      action: "absence.undo",
      before: "欠勤",
      after: "記録なし",
    });
  });

  it("AC-A17 上長と人事・労務は決められ、監査と給与の担当は決められない。上長が決めた日は、決めた人が本人の記録に残る", async () => {
    const dependencies = await setup();
    const employees = dependencies.repositories.employees.list();
    const managerId = approverIdsFor("E010", employees, "2026-12-25")[0]!;
    const manager = find(dependencies, managerId);
    expect(canDecideAbsence(dependencies, manager, "E010")).toBe(true);
    expect(
      canDecideAbsence(dependencies, find(dependencies, "E002"), "E010"),
    ).toBe(true);
    // 給与の担当（E030）は全員の勤務表を読むが、決めない
    const payroll = find(dependencies, "E030");
    expect(canDecideAbsence(dependencies, payroll, "E010")).toBe(false);
    expect(() =>
      setAbsenceDecision(dependencies, payroll, {
        employeeId: "E010",
        date: firstNoRecordDay(dependencies),
        absent: true,
      }),
    ).toThrow(AbsenceDecisionError);
    const date = firstNoRecordDay(dependencies);
    setAbsenceDecision(dependencies, manager, {
      employeeId: "E010",
      date,
      absent: true,
    });
    expect(
      dependencies.repositories.absenceDecisions.listByEmployee("E010")[0]
        ?.decidedBy,
    ).toBe(managerId);
  });

  it("AC-A17 記録なしでない日と、締めた月の日は決められない。確定した月は未確定に戻す", async () => {
    const dependencies = await setup();
    const e010 = find(dependencies, "E010");
    expect(() =>
      setAbsenceDecision(dependencies, e010, {
        employeeId: "E010",
        date: "2026-12-26",
        absent: true,
      }),
    ).toThrow(/記録なしの日ではない/);

    const date = firstNoRecordDay(dependencies);
    const { monthlyCloses } = dependencies.repositories;
    const close = {
      id: monthlyCloseIdOf("E010", "2026-12"),
      employeeId: "E010",
      month: "2026-12",
      updatedAt: now,
      updatedBy: "E002",
      absenceRule: "decided",
    } as const;
    monthlyCloses.save({ ...close, stage: CloseStage.closed });
    expect(() =>
      setAbsenceDecision(dependencies, e010, {
        employeeId: "E010",
        date,
        absent: true,
      }),
    ).toThrow(/締めた月/);

    monthlyCloses.save({ ...close, stage: CloseStage.confirmed });
    setAbsenceDecision(dependencies, e010, {
      employeeId: "E010",
      date,
      absent: true,
    });
    expect(monthlyCloses.find("E010", "2026-12")?.stage).toBe(CloseStage.open);
  });

  it("AC-A18 この数え方の前に確定した月は、記録なしの日も欠勤日数に入れたまま出し、確定し直すと今の数え方にする", async () => {
    const dependencies = await setup();
    const { monthlyCloses } = dependencies.repositories;
    const open = rowOf(dependencies, "E010");
    monthlyCloses.save({
      id: monthlyCloseIdOf("E010", "2026-12"),
      employeeId: "E010",
      month: "2026-12",
      stage: CloseStage.confirmed,
      updatedAt: now,
      updatedBy: "E010",
    });
    expect(rowOf(dependencies, "E010")).toMatchObject({
      absentDays: open.noRecordDays,
      noRecordDays: 0,
    });
    monthlyCloses.save({
      id: monthlyCloseIdOf("E010", "2026-12"),
      employeeId: "E010",
      month: "2026-12",
      stage: CloseStage.confirmed,
      updatedAt: now,
      updatedBy: "E010",
      absenceRule: "decided",
    });
    expect(rowOf(dependencies, "E010")).toMatchObject({
      absentDays: 0,
      noRecordDays: open.noRecordDays,
    });
  });

  it("AC-A18 給与向けのCSVは、記録なし日数を最後の列に出し、前からの列の並びを変えない", async () => {
    const dependencies = await setup();
    const csv = toPayrollCsv(
      payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
    );
    const [header, ...lines] = csv.replace("﻿", "").split("\r\n");
    const columns = header!.split(",");
    expect(columns.at(-1)).toBe("記録なし日数");
    expect(columns.indexOf("欠勤日数")).toBe(20);
    const e010 = lines.find((line) => line.startsWith("E010,"))!.split(",");
    expect(e010.at(-1)).toBe(String(rowOf(dependencies, "E010").noRecordDays));
  });

  it("AC-A18 未確定から確定した月には今の数え方の印を付ける", async () => {
    const dependencies = await setup();
    changeCloseStage(dependencies, find(dependencies, "E010"), {
      action: CloseAction.confirm,
      employeeId: "E010",
      month: "2026-12",
      warningsAccepted: true,
    });
    expect(
      dependencies.repositories.monthlyCloses.find("E010", "2026-12"),
    ).toMatchObject({ stage: CloseStage.confirmed, absenceRule: "decided" });
    expect(rowOf(dependencies, "E010").absentDays).toBe(0);
  });
});
