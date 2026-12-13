import { exportBackup } from "../data/backup";
import { loadTestData } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { RequestKind } from "../domain/request";
import { ActorRuleError } from "./actor";
import { searchAuditLogs } from "./audit-view";
import { resetPassword } from "./auth";
import { importData } from "./data-management";
import { saveEmployee } from "./employees";
import { RetiredEmployeeError } from "./employment";
import { changeCloseStage } from "./monthly-close";
import { payrollRowsOf } from "./payroll";
import { decideRequest, submitRequest } from "./requests";
import {
  saveCalendar,
  saveClosingDay,
  saveLeaveTypes,
  saveOvertimeAgreement,
} from "./settings";
import { saveShiftMonth } from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { saveWorkStyle } from "./work-styles";

/** 試しのデータを読み込んだ状態。業務日付は2026-12-14 */
async function setup() {
  const context = createTestDependencies("2026-12-14T00:00:00Z");
  await loadTestData(context.store, context.dependencies.now());
  return context;
}

type Context = Awaited<ReturnType<typeof setup>>;

const employeeOf = ({ dependencies }: Context, id: string): Employee => {
  const found = dependencies.repositories.employees
    .list()
    .find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

/** 権限の要る操作を、渡した人で1つずつ試す */
function adminOperations(context: Context, actor: Employee) {
  const { dependencies, store } = context;
  const settings = dependencies.repositories.settings.get();
  const json = JSON.stringify(exportBackup(store, dependencies.now()));
  return {
    従業員の登録: () =>
      saveEmployee(dependencies, actor, {
        ...employeeOf(context, "E004"),
        name: "試験 変更",
      }),
    勤務形態の登録: () =>
      saveWorkStyle(
        dependencies,
        actor,
        dependencies.repositories.workStyles.list()[0]!,
      ),
    休日の登録: () => saveCalendar(dependencies, actor, settings.calendar),
    休暇の種類の登録: () =>
      saveLeaveTypes(dependencies, actor, settings.leaveTypes),
    "36協定の登録": () =>
      saveOvertimeAgreement(dependencies, actor, settings.overtimeAgreement),
    締め日の変更: () => saveClosingDay(dependencies, actor, 20),
    月の締め: () =>
      changeCloseStage(dependencies, actor, {
        action: "close",
        employeeId: "E004",
        month: "2026-12",
      }),
    シフトの割り当て: () =>
      saveShiftMonth(dependencies, actor, {
        employeeId: "E009",
        month: "2026-12",
        patternIds: {},
      }),
    給与向けの集計: () => payrollRowsOf(dependencies, actor, "2026-12"),
    監査ログの検索: () => searchAuditLogs(dependencies, actor, {}),
    データの読み込み: () => importData(dependencies, store, actor.id, json),
  };
}

describe("J-01 ユースケースで、操作する人の権限と相手を確かめる", () => {
  it("AC-J02 AC-H04 画面から渡された権限は信じず、保存されている権限で断る。何も変わらない", async () => {
    const context = await setup();
    const { dependencies } = context;
    // 従業員の E004 が、権限を書き足した自分の値を渡す
    const forged: Employee = {
      ...employeeOf(context, "E004"),
      roles: ["employee", "manager", "hr", "auditor", "admin"],
    };
    const logsBefore = dependencies.repositories.auditLogs.list().length;
    const employeesBefore = dependencies.repositories.employees.list();

    Object.entries(adminOperations(context, forged)).forEach(
      ([name, operate]) => {
        expect(operate, name).toThrow();
      },
    );
    await expect(
      resetPassword(dependencies, forged.id, "E005", "new-password-1"),
    ).rejects.toThrow("システム管理者だけ");

    expect(dependencies.repositories.auditLogs.list()).toHaveLength(logsBefore);
    expect(dependencies.repositories.employees.list()).toEqual(employeesBefore);
  });

  it("AC-H03 J-01 退職日を過ぎた人は、権限があっても操作できない", async () => {
    const context = await setup();
    const { dependencies } = context;
    // 人事・労務の E002 を2026-12-10で退職にする
    saveEmployee(dependencies, employeeOf(context, "E001"), {
      ...employeeOf(context, "E002"),
      retireDate: "2026-12-10",
    });
    const retiredHr = employeeOf(context, "E002");

    expect(() =>
      saveCalendar(
        dependencies,
        retiredHr,
        dependencies.repositories.settings.get().calendar,
      ),
    ).toThrow(RetiredEmployeeError);
    expect(() =>
      saveEmployee(dependencies, retiredHr, {
        ...employeeOf(context, "E004"),
        name: "試験 変更",
      }),
    ).toThrow(RetiredEmployeeError);
  });

  it("AC-H03 D-04 退職した上長は、部下の申請を承認できない", async () => {
    const context = await setup();
    const { dependencies } = context;
    const request = submitRequest(dependencies, {
      applicantId: "E004",
      kind: RequestKind.overtime,
      targetDate: "2026-12-15",
      reason: "月末の締め",
      correctedPunch: undefined,
      plannedMinutes: 60,
    });
    saveEmployee(dependencies, employeeOf(context, "E001"), {
      ...employeeOf(context, "E003"),
      retireDate: "2026-12-10",
    });

    expect(() =>
      decideRequest(dependencies, {
        requestId: request.id,
        deciderId: "E003",
        decision: "approved",
        comment: "",
      }),
    ).toThrow(RetiredEmployeeError);
  });

  it("AC-J01 D-04 B-02 自分が承認する部下でない人の、申請の承認とシフトの割り当てはできない", async () => {
    const context = await setup();
    const { dependencies } = context;
    const request = submitRequest(dependencies, {
      applicantId: "E004",
      kind: RequestKind.overtime,
      targetDate: "2026-12-15",
      reason: "月末の締め",
      correctedPunch: undefined,
      plannedMinutes: 60,
    });

    // E004 の上長は E003。E008 の部下ではない
    expect(() =>
      decideRequest(dependencies, {
        requestId: request.id,
        deciderId: "E008",
        decision: "approved",
        comment: "",
      }),
    ).toThrow("直属の上長か代理承認者");
    // E009 の承認者は E008 と、その代理承認者の E003。E004 は割り当てられない
    expect(() =>
      saveShiftMonth(dependencies, employeeOf(context, "E004"), {
        employeeId: "E009",
        month: "2026-12",
        patternIds: {},
      }),
    ).toThrow("割り当てられるのは");
  });

  it("J-03 保存されていない人の操作は断る", async () => {
    const context = await setup();
    const unknown: Employee = {
      ...employeeOf(context, "E001"),
      id: "X999",
    };

    expect(() =>
      saveClosingDay(context.dependencies, unknown, undefined),
    ).toThrow(ActorRuleError);
  });
});
