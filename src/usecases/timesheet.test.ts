import { testEmployees, testWorkStyles } from "../demo/test-data";
import { recordPunch } from "./punch";
import { createTestDependencies } from "./test-dependencies";
import { fallbackWorkStyle, monthlyTimesheetOf } from "./timesheet";

const employee = testEmployees.find(({ id }) => id === "E004")!;

describe("monthlyTimesheetOf", () => {
  it("従業員の勤務形態と会社の暦で、打刻から月の時間を計算する", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-01T00:00:00Z",
    );
    testWorkStyles.forEach((style) =>
      dependencies.repositories.workStyles.save(style),
    );
    const punch = (kind: "clockIn" | "clockOut", instant: string) => {
      setNow(instant);
      recordPunch(dependencies, {
        employeeId: employee.id,
        kind,
        location: "office",
      });
    };
    // 日曜 2026-12-13 の 10:00〜15:00（日本の時刻）
    punch("clockIn", "2026-12-13T01:00:00Z");
    punch("clockOut", "2026-12-13T06:00:00Z");

    const { style, result } = monthlyTimesheetOf(
      dependencies,
      employee,
      "2026-12",
    );

    expect(style.id).toBe(employee.workStyleId);
    expect(result.days).toHaveLength(31);
    expect(result.legalHolidayMinutes).toBe(300);
    expect(result.legalOvertimeMinutes).toBe(0);
  });

  it("勤務形態が見つからない時は、既定の固定時間で計算する", () => {
    const { dependencies } = createTestDependencies("2026-12-01T00:00:00Z");

    const { style } = monthlyTimesheetOf(dependencies, employee, "2026-12");

    expect(style).toBe(fallbackWorkStyle);
  });
});
