import { testEmployees, testMonthlyCloses } from "../demo/test-data";
import { defaultCompanySettings } from "../domain/company-settings";
import { annualLeaveTypeId } from "../domain/leave";
import { createCollectionRepositories } from "../data/collection-repositories";
import { createMemoryStore } from "../data/memory/memory-store";
import { saveCalendar, saveLeaveTypes, SettingsRuleError } from "./settings";
import { submitRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";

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

  it("AC-H12 L-03 所定休日の曜日は法定休日の曜日と重ねない", () => {
    const dependencies = setup();
    const { calendar } = dependencies.repositories.settings.get();

    saveCalendar(dependencies, byId("E002"), {
      ...calendar,
      legalHolidayWeekday: 6,
      scheduledHolidayWeekdays: [0, 6],
    });

    expect(dependencies.repositories.settings.get().calendar).toMatchObject({
      legalHolidayWeekday: 6,
      scheduledHolidayWeekdays: [0],
    });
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
  it("AC-H13 2027年末までの国民の祝日と年末年始が入っている", () => {
    const { calendar } =
      createCollectionRepositories(createMemoryStore()).settings.get();

    expect(calendar).toEqual(defaultCompanySettings.calendar);
    expect(calendar.holidays).toEqual(
      expect.arrayContaining([
        "2027-01-01",
        "2027-01-11",
        "2027-02-11",
        "2027-02-23",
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
      ]),
    );
  });
});
