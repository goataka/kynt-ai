import { defaultCompanySettings } from "../../domain/company-settings";
import type { Employee } from "../../domain/employee";
import type { Punch } from "../../domain/punch";
import type { MonthlyClose } from "../../domain/monthly-close";
import type { Repositories } from "../repositories";

const employee: Employee = {
  id: "e1",
  name: "試し 太郎",
  department: "開発部",
  managerId: undefined,
  delegateId: undefined,
  roles: ["employee"],
  hireDate: "2024-04-01",
  workStyleId: "W01",
};

const punch = (id: string, employeeId: string): Punch => ({
  id,
  employeeId,
  kind: "clockIn",
  location: "office",
  punchedAt: "2026-12-14T09:00:00+09:00",
});

/** どの保存先のリポジトリにも同じ振る舞いを求める契約テスト */
export function describeRepositoriesContract(
  adapterName: string,
  createRepositories: () => Repositories,
) {
  describe(`${adapterName} のリポジトリの契約`, () => {
    it("従業員を保存し、同じIDは上書きする", () => {
      const { employees } = createRepositories();

      employees.save(employee);
      employees.save({ ...employee, name: "試し 次郎" });

      expect(employees.list()).toEqual([{ ...employee, name: "試し 次郎" }]);
    });

    it("打刻を追記し、従業員ごとに順に返す", () => {
      const { punches } = createRepositories();

      punches.append(punch("p1", "e1"));
      punches.append(punch("p2", "e2"));
      punches.append(punch("p3", "e1"));

      expect(punches.listByEmployee("e1").map(({ id }) => id)).toEqual([
        "p1",
        "p3",
      ]);
    });

    it("監査ログを追記した順に返す", () => {
      const { auditLogs } = createRepositories();
      const log = {
        actorId: "e1",
        action: "punch",
        targetId: "p1",
        occurredAt: "2026-12-14T09:00:00+09:00",
        detail: "",
      };

      auditLogs.append({ ...log, id: "a1" });
      auditLogs.append({ ...log, id: "a2" });

      expect(auditLogs.list().map(({ id }) => id)).toEqual(["a1", "a2"]);
    });

    it("申請を保存し、同じIDは順番を変えずに上書きする", () => {
      const { requests } = createRepositories();
      const request = {
        id: "r1",
        applicantId: "e1",
        kind: "overtime",
        targetDate: "2026-12-14",
        reason: "",
        correctedPunch: undefined,
        status: "pending",
        requestedAt: "2026-12-14T09:00:00+09:00",
        deciderId: undefined,
        decidedAt: undefined,
        decisionComment: "",
      } as const;

      requests.save(request);
      requests.save({ ...request, id: "r2" });
      requests.save({ ...request, status: "approved" });

      expect(requests.list().map(({ id, status }) => [id, status])).toEqual([
        ["r1", "approved"],
        ["r2", "pending"],
      ]);
    });

    it("勤務形態を保存し、同じIDは上書きする", () => {
      const { workStyles } = createRepositories();
      const style = {
        id: "W01",
        name: "固定時間",
        kind: "fixed",
        scheduledMinutes: 480,
        deemedMinutes: 0,
      } as const;

      workStyles.save(style);
      workStyles.save({ ...style, scheduledMinutes: 360 });

      expect(workStyles.list()).toEqual([{ ...style, scheduledMinutes: 360 }]);
    });

    it("会社の設定は、保存が無ければ既定の値を返し、保存すれば置き換える", () => {
      const { settings } = createRepositories();

      expect(settings.get()).toEqual(defaultCompanySettings);

      const changed = {
        ...defaultCompanySettings,
        calendar: { ...defaultCompanySettings.calendar, holidays: [] },
      };
      settings.save(changed);

      expect(settings.get()).toEqual(changed);
    });

    it("子の看護等休暇と介護休暇が無い前の版の設定にも、2つの種類を足して返す。要件 E-10", () => {
      const { settings } = createRepositories();
      settings.save({
        ...defaultCompanySettings,
        leaveTypes: defaultCompanySettings.leaveTypes.filter(
          ({ id }) => id !== "childCare" && id !== "familyCare",
        ),
      });

      expect(settings.get().leaveTypes).toEqual(
        defaultCompanySettings.leaveTypes,
      );
    });

    it("何も保存していない時は空を返す", () => {
      const repositories = createRepositories();

      expect(repositories.employees.list()).toEqual([]);
      expect(repositories.punches.listByEmployee("e1")).toEqual([]);
      expect(repositories.auditLogs.list()).toEqual([]);
      expect(repositories.requests.list()).toEqual([]);
      expect(repositories.workStyles.list()).toEqual([]);
      expect(repositories.monthlyRecords.listByEmployee("e1")).toEqual([]);
    });

    it("移行した月の合計を、同じ人と月は上書きし、月の順に返す", () => {
      const { monthlyRecords } = createRepositories();
      const record = (month: string, legalOvertimeMinutes: number) => ({
        id: `e1-${month}`,
        employeeId: "e1",
        month,
        legalOvertimeMinutes,
        legalHolidayMinutes: 0,
        workingMinutes: 0,
      });

      monthlyRecords.save(record("2026-11", 60));
      monthlyRecords.save(record("2026-10", 30));
      monthlyRecords.save(record("2026-11", 90));

      expect(monthlyRecords.listByEmployee("e1")).toEqual([
        record("2026-10", 30),
        record("2026-11", 90),
      ]);
      expect(monthlyRecords.listByEmployee("e2")).toEqual([]);
    });

    it("月の締めの状態を、同じ人と月は上書きし、人と月で探せる", () => {
      const { monthlyCloses } = createRepositories();
      const close = (employeeId: string, stage: MonthlyClose["stage"]) => ({
        id: `${employeeId}-2026-12`,
        employeeId,
        month: "2026-12",
        stage,
        updatedAt: "2026-12-25T00:00:00Z",
        updatedBy: employeeId,
      });

      monthlyCloses.save(close("e1", "confirmed"));
      monthlyCloses.save(close("e1", "approved"));
      monthlyCloses.save(close("e2", "confirmed"));

      expect(monthlyCloses.find("e1", "2026-12")?.stage).toBe("approved");
      expect(monthlyCloses.find("e1", "2026-11")).toBeUndefined();
      expect(monthlyCloses.list()).toHaveLength(2);
    });

    it("シフトの割り当てを、同じ人と日は上書きし、外せて、人ごとに日の順で返す", () => {
      const { shiftAssignments } = createRepositories();
      const assign = (employeeId: string, date: string, patternId: string) => ({
        id: `${employeeId}:${date}`,
        employeeId,
        date,
        patternId,
      });

      shiftAssignments.save(assign("e1", "2026-12-02", "P1"));
      shiftAssignments.save(assign("e1", "2026-12-01", "P1"));
      shiftAssignments.save(assign("e1", "2026-12-01", "P2"));
      shiftAssignments.save(assign("e2", "2026-12-01", "P1"));
      shiftAssignments.remove("e1:2026-12-02");

      expect(shiftAssignments.listByEmployee("e1")).toEqual([
        assign("e1", "2026-12-01", "P2"),
      ]);
      expect(shiftAssignments.listByEmployee("e2")).toHaveLength(1);
    });

    it("パソコンの記録は、同じ人と日を置き換え、人ごとに返す。要件 A-08", () => {
      const { pcLogs } = createRepositories();
      const log = {
        id: "E004-2026-12-01",
        employeeId: "E004",
        date: "2026-12-01",
        logonAt: "2026-12-01T00:00:00.000Z",
      };
      pcLogs.save(log);
      pcLogs.save({ ...log, logonAt: "2026-12-01T00:30:00.000Z" });
      pcLogs.save({ ...log, id: "E005-2026-12-01", employeeId: "E005" });

      expect(pcLogs.listByEmployee("E004")).toEqual([
        { ...log, logonAt: "2026-12-01T00:30:00.000Z" },
      ]);
    });

    it("オンコールの待機の日を、人ごとに日の順で読み、消せる", () => {
      const { onCallDuties } = createRepositories();
      const late = {
        id: "e1:2026-12-06",
        employeeId: "e1",
        date: "2026-12-06",
      };
      const early = {
        id: "e1:2026-12-05",
        employeeId: "e1",
        date: "2026-12-05",
      };
      onCallDuties.save(late);
      onCallDuties.save(early);
      onCallDuties.save({
        id: "e2:2026-12-05",
        employeeId: "e2",
        date: "2026-12-05",
      });

      expect(onCallDuties.listByEmployee("e1")).toEqual([early, late]);
      onCallDuties.remove(early.id);
      expect(onCallDuties.listByEmployee("e1")).toEqual([late]);
    });

    it("健康・福祉確保措置の記録を足して読める", () => {
      const { healthMeasures } = createRepositories();
      const record = {
        id: "m1",
        employeeId: "e1",
        date: "2026-12-20",
        kind: "healthCheck" as const,
        recordedById: "e2",
        recordedOn: "2026-12-21",
      };

      healthMeasures.save(record);

      expect(healthMeasures.list()).toEqual([record]);
    });

    it("医師の面接指導の申出を、同じ人と月は上書きする", () => {
      const { healthInterviewRequests } = createRepositories();
      const request = {
        id: "e1:2026-11",
        employeeId: "e1",
        month: "2026-11",
        requestedOn: "2026-12-02",
      };

      healthInterviewRequests.save(request);
      healthInterviewRequests.save({ ...request, acceptedOn: "2026-12-03" });

      expect(healthInterviewRequests.list()).toEqual([
        { ...request, acceptedOn: "2026-12-03" },
      ]);
    });
  });
}
