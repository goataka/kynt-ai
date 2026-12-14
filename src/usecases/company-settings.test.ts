import { testEmployees, testMonthlyCloses } from "../demo/test-data";
import { defaultCompanySettings } from "../domain/company-settings";
import { annualLeaveTypeId } from "../domain/leave";
import { createCollectionRepositories } from "../data/collection-repositories";
import { createMemoryStore } from "../data/memory/memory-store";
import {
  saveCalendar,
  saveLeaveTypes,
  saveRestInterval,
  SettingsRuleError,
} from "./settings";
import { restIntervalOf } from "../domain/rest-interval";
import { recordPunch } from "./punch";
import { submitRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  testMonthlyCloses.forEach((c) =>
    dependencies.repositories.monthlyCloses.save(c),
  );
  return dependencies;
}

const byId = (id: string) => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("休日の決まり", () => {
  it("AC-H10 H-03 人事が会社の休日を足すと、その日は所定休日になり、監査ログに残る", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    saveCalendar(dependencies, byId("E002"), {
      ...calendar,
      holidays: [...calendar.holidays, "2026-12-28"],
    });

    expect(
      dependencies.repositories.settings.get().calendar.holidays,
    ).toContain("2026-12-28");
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "calendarChanged", detail: "2026-12-28" },
    ]);
  });

  it("H-03 従業員と上長は休日を変えられない", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    expect(() => saveCalendar(dependencies, byId("E003"), calendar)).toThrow(
      SettingsRuleError,
    );
  });

  it.each([
    ["法定休日を所定休日の曜日に移す", { legalHolidayWeekday: 6 }],
    ["所定休日に法定休日の曜日を足す", { scheduledHolidayWeekdays: [0, 6] }],
  ] as const)(
    "AC-H12 L-03 所定休日の曜日と法定休日の曜日が重なる時（%s）は、黙って捨てずに断り、何も変えない",
    (_, change) => {
      const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
      testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
      const { calendar } = dependencies.repositories.settings.get();

      expect(() =>
        saveCalendar(dependencies, byId("E002"), { ...calendar, ...change }),
      ).toThrow("所定休日の曜日なので、法定休日の曜日にできません");
      expect(dependencies.repositories.settings.get().calendar).toEqual(
        calendar,
      );
      expect(dependencies.repositories.auditLogs.list()).toEqual([]);
    },
  );

  it("AC-H12 L-03 重ならなければ、法定休日の曜日を変えられる", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    const { calendar } = dependencies.repositories.settings.get();

    saveCalendar(dependencies, byId("E002"), {
      ...calendar,
      legalHolidayWeekday: 6,
      scheduledHolidayWeekdays: [0],
    });

    expect(dependencies.repositories.settings.get().calendar).toMatchObject({
      legalHolidayWeekday: 6,
      scheduledHolidayWeekdays: [0],
    });
  });

  it.each([
    ["所定休日の曜日", { scheduledHolidayWeekdays: [3, 6] }],
    ["法定休日の曜日", { legalHolidayWeekday: 1 }],
  ] as const)(
    "AC-H14 L-21 G-02 締めた月があると、%sは変えられず、理由を出す",
    (_, change) => {
      const dependencies = setup();
      const { calendar } = dependencies.repositories.settings.get();

      expect(() =>
        saveCalendar(dependencies, byId("E002"), { ...calendar, ...change }),
      ).toThrow(
        "締めた月が1件あるので、法定休日と所定休日の曜日は変えられません（最も古いのは E004 の 2026-11分）",
      );
      expect(dependencies.repositories.settings.get().calendar).toEqual(
        calendar,
      );
    },
  );

  it("AC-H14 L-21 締めた月があっても、曜日を変えずに締めていない月の休日は足せる", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    saveCalendar(dependencies, byId("E002"), {
      ...calendar,
      scheduledHolidayWeekdays: [6, 6],
      holidays: [...calendar.holidays, "2027-08-13"],
    });

    expect(
      dependencies.repositories.settings.get().calendar.holidays,
    ).toContain("2027-08-13");
  });

  it("AC-H11 H-03 G-02 締めた月に入る日の休日は変えられない", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    expect(() =>
      saveCalendar(dependencies, byId("E002"), {
        ...calendar,
        holidays: [...calendar.holidays, "2026-11-20"],
      }),
    ).toThrow("締めた月");
  });

  it("AC-H11 H-03 G-02 締めた月に入る日の休日は外せず、理由を出し、何も変えない", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();
    const closedHoliday = calendar.holidays.find((date) =>
      date.startsWith("2026-11-"),
    );
    if (!closedHoliday) throw new Error("2026年11月の休日がありません");

    expect(() =>
      saveCalendar(dependencies, byId("E002"), {
        ...calendar,
        holidays: calendar.holidays.filter((date) => date !== closedHoliday),
      }),
    ).toThrow("締めた月");
    expect(dependencies.repositories.settings.get().calendar).toEqual(calendar);
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });

  it("H-03 年-月-日でない休日は足せない", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    expect(() =>
      saveCalendar(dependencies, byId("E002"), {
        ...calendar,
        holidays: ["2027-02-30"],
      }),
    ).toThrow("年-月-日");
  });
});

describe("休暇の種類", () => {
  it("AC-E14 E-05 人事が休暇の種類を足すと、申請で選べる", () => {
    const dependencies = setup();
    const { leaveTypes } = dependencies.repositories.settings.get();

    saveLeaveTypes(dependencies, byId("E002"), [
      ...leaveTypes,
      { id: "refresh", name: "リフレッシュ休暇", paid: true },
    ]);
    const request = submitRequest(dependencies, {
      applicantId: "E004",
      kind: "leave",
      targetDate: "2026-12-24",
      reason: "",
      correctedPunch: undefined,
      leave: { typeId: "refresh", unit: "full" },
    });

    expect(request.leave?.typeId).toBe("refresh");
  });

  it("AC-E15 E-05 年次有給休暇は外せず、無給にもできない", () => {
    const dependencies = setup();
    const { leaveTypes } = dependencies.repositories.settings.get();

    expect(() =>
      saveLeaveTypes(
        dependencies,
        byId("E002"),
        leaveTypes.filter(({ id }) => id !== annualLeaveTypeId),
      ),
    ).toThrow("年次有給休暇");
    expect(() =>
      saveLeaveTypes(
        dependencies,
        byId("E002"),
        leaveTypes.map((type) => ({ ...type, paid: false })),
      ),
    ).toThrow("年次有給休暇");
  });

  it("AC-E17 E-05 名前が空か重なる時は登録しない", () => {
    const dependencies = setup();
    const { leaveTypes } = dependencies.repositories.settings.get();

    expect(() =>
      saveLeaveTypes(dependencies, byId("E002"), [
        ...leaveTypes,
        { id: "x", name: " ", paid: true },
      ]),
    ).toThrow("名前");
    expect(() =>
      saveLeaveTypes(dependencies, byId("E002"), [
        ...leaveTypes,
        { id: "x", name: "慶弔休暇", paid: true },
      ]),
    ).toThrow("2つ");
  });

  it("AC-E16 E-05 申請で使った種類は外せない", () => {
    const dependencies = setup();
    const { leaveTypes } = dependencies.repositories.settings.get();
    submitRequest(dependencies, {
      applicantId: "E004",
      kind: "leave",
      targetDate: "2026-12-24",
      reason: "",
      correctedPunch: undefined,
      leave: { typeId: "bereavement", unit: "full" },
    });

    expect(() =>
      saveLeaveTypes(
        dependencies,
        byId("E002"),
        leaveTypes.filter(({ id }) => id !== "bereavement"),
      ),
    ).toThrow("使われている");
  });
});

describe("空で始めた時の会社の休日", () => {
  it("AC-H13 2027年末までの国民の祝日と年末年始が入っている。2027年は内閣府の公表のとおり", () => {
    const { calendar } =
      createCollectionRepositories(createMemoryStore()).settings.get();

    expect(calendar).toEqual(defaultCompanySettings.calendar);
    // 2027-01-02、01-03、12-29〜31 は年末年始。2027-03-22 は春分の日（日曜）の振替休日
    expect(calendar.holidays.filter((date) => date.startsWith("2027"))).toEqual(
      [
        "2027-01-01",
        "2027-01-02",
        "2027-01-03",
        "2027-01-11",
        "2027-02-11",
        "2027-02-23",
        "2027-03-21",
        "2027-03-22",
        "2027-04-29",
        "2027-05-03",
        "2027-05-04",
        "2027-05-05",
        "2027-07-19",
        "2027-08-11",
        "2027-09-20",
        "2027-09-23",
        "2027-10-11",
        "2027-11-03",
        "2027-11-23",
        "2027-12-29",
        "2027-12-30",
        "2027-12-31",
      ],
    );
  });
});

describe("休日と休暇の種類（受け入れ基準の補強）", () => {
  it("AC-H10 H-03 I-01 2027-08-13 を休日に足すと、その日は所定休日として計算し、監査ログに残る", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2027-08-01T00:00:00Z",
    );
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    const employee = byId("E004");
    // 金曜 2027-08-13 の 9:00〜18:00、休憩 12:00〜13:00（日本の時刻）
    (
      [
        ["clockIn", "2027-08-13T00:00:00Z"],
        ["breakStart", "2027-08-13T03:00:00Z"],
        ["breakEnd", "2027-08-13T04:00:00Z"],
        ["clockOut", "2027-08-13T09:00:00Z"],
      ] as const
    ).forEach(([kind, instant]) => {
      setNow(instant);
      recordPunch(dependencies, {
        employeeId: employee.id,
        kind,
        location: "office",
      });
    });
    setNow("2027-08-14T00:00:00Z");
    const dayOf = () =>
      monthlyTimesheetOf(dependencies, employee, "2027-08").result.days.find(
        ({ date }) => date === "2027-08-13",
      );
    expect(dayOf()?.dayType).toBe("workday");
    const { calendar } = dependencies.repositories.settings.get();

    saveCalendar(dependencies, byId("E002"), {
      ...calendar,
      holidays: [...calendar.holidays, "2027-08-13"],
    });

    expect(dayOf()).toMatchObject({
      dayType: "scheduledHoliday",
      scheduledHolidayMinutes: 480,
    });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter(({ action }) => action === "calendarChanged"),
    ).toMatchObject([{ actorId: "E002", detail: "2027-08-13" }]);
  });

  it("AC-E14 E-05 I-01 休暇の種類を足すと、監査ログに変更前と変更後が残る", () => {
    const dependencies = setup();
    const { leaveTypes } = dependencies.repositories.settings.get();

    saveLeaveTypes(dependencies, byId("E002"), [
      ...leaveTypes,
      { id: "refresh", name: "リフレッシュ休暇", paid: true },
    ]);

    const [log] = dependencies.repositories.auditLogs.list();
    expect(log).toMatchObject({
      action: "leaveTypesChanged",
      actorId: "E002",
      targetId: "company",
    });
    expect(log?.before).not.toContain("リフレッシュ休暇");
    expect(log?.after).toContain("リフレッシュ休暇（有給）");
  });
});

describe("勤務間インターバル（C-07）", () => {
  it("AC-C22 L-50 人事が休息の時間を11時間から9時間に変えると、変更前と変更後が監査ログに残る", () => {
    const dependencies = setup();

    saveRestInterval(dependencies, byId("E002"), 9 * 60);

    expect(restIntervalOf(dependencies.repositories.settings.get())).toBe(
      9 * 60,
    );
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      {
        action: "restIntervalChanged",
        before: "11時間",
        after: "9時間",
      },
    ]);
  });

  it("AC-C21 L-50 0にすると使わないと監査ログに残る", () => {
    const dependencies = setup();

    saveRestInterval(dependencies, byId("E002"), 0);

    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "restIntervalChanged", after: "使わない" },
    ]);
  });

  it("C-07 従業員と上長は休息の時間を変えられず、範囲の外の値も入れられない", () => {
    const dependencies = setup();

    expect(() => saveRestInterval(dependencies, byId("E003"), 9 * 60)).toThrow(
      SettingsRuleError,
    );
    expect(() => saveRestInterval(dependencies, byId("E002"), 25 * 60)).toThrow(
      "0時間から24時間",
    );
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });
});
