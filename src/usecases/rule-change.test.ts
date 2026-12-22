import { CollectionName } from "../data/collection-store";
import { loadTestData } from "../demo/test-data";
import { recordPunch } from "./punch";
import { searchAuditLogs } from "./audit-view";
import type { Dependencies } from "./dependencies";
import {
  saveCalendar,
  saveClosingDay,
  saveLeaveTypes,
  saveOvertimeAgreement,
} from "./settings";
import { createTestDependencies } from "./test-dependencies";
import { saveWorkStyle } from "./work-styles";

/* 会社のルールを変えた時の、理由と承認。要件 I-07 */
async function setup() {
  const now = "2026-12-24T23:30:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  // 締めた月があると締め日を変えられないので、締めの記録を外す
  store.write(CollectionName.monthlyCloses, []);
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const lastLog = (dependencies: Dependencies) =>
  dependencies.repositories.auditLogs.list().at(-1)!;

describe("会社のルールの変更の理由と承認", () => {
  it("AC-I07 36協定、締め日、休日、休暇の種類、勤務形態を変える時に書いた理由と承認が、監査ログの理由に残る", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    const settings = dependencies.repositories.settings.get();
    const note = { reason: "繁忙期に合わせる", approval: "労使協定の締結" };

    saveOvertimeAgreement(
      dependencies,
      hr,
      { ...settings.overtimeAgreement, monthlyLimitMinutes: 40 * 60 },
      note,
    );
    expect(lastLog(dependencies)).toMatchObject({
      action: "overtimeAgreementChanged",
      reason: "繁忙期に合わせる（承認：労使協定の締結）",
    });

    saveClosingDay(dependencies, hr, 20, { reason: "給与の締めに合わせる" });
    expect(lastLog(dependencies).reason).toBe("給与の締めに合わせる");

    saveCalendar(
      dependencies,
      hr,
      {
        ...settings.calendar,
        holidays: [...settings.calendar.holidays, "2027-03-01"],
      },
      { approval: "社長の決裁" },
    );
    expect(lastLog(dependencies).reason).toBe("承認：社長の決裁");

    saveLeaveTypes(
      dependencies,
      hr,
      [
        ...settings.leaveTypes,
        { id: "refresh", name: "リフレッシュ休暇", paid: true },
      ],
      { reason: "  ", approval: "" },
    );
    expect(lastLog(dependencies).reason).toBeUndefined();

    const style = dependencies.repositories.workStyles.list()[0]!;
    saveWorkStyle(
      dependencies,
      hr,
      { ...style, name: `${style.name}（改）` },
      {
        reason: "名前をそろえる",
      },
    );
    expect(lastLog(dependencies)).toMatchObject({
      action: "workStyle.update",
      reason: "名前をそろえる",
    });
  });

  it("AC-I07 監査ログを、会社のルールの変更だけに絞って探せる", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    recordPunch(dependencies, {
      employeeId: "E004",
      kind: "clockIn",
      location: "office",
    });
    saveClosingDay(dependencies, hr, 25, { reason: "給与の締めに合わせる" });

    const all = searchAuditLogs(dependencies, find(dependencies, "E010"), {
      from: "2026-12-25",
      to: "2026-12-25",
    });
    const rules = searchAuditLogs(dependencies, find(dependencies, "E010"), {
      from: "2026-12-25",
      to: "2026-12-25",
      ruleChangesOnly: true,
    });

    expect(all.map(({ action }) => action)).toEqual(
      expect.arrayContaining(["punch", "closingDayChanged"]),
    );
    expect(rules.map(({ action }) => action)).toEqual(["closingDayChanged"]);
  });
});
