import { render, screen } from "@testing-library/react";
import { testEmployees, testWorkStyles } from "../demo/test-data";
import type { MonthlyResult } from "../domain/time-calculation";
import { PrintableTimesheet } from "./PrintableTimesheet";

const emptyResult = {
  month: "2027-04",
  days: [],
  workDays: 0,
  actualMinutes: 0,
  workingMinutes: 0,
  scheduledExcessMinutes: 0,
  legalOvertimeMinutes: 0,
  overSixtyHoursMinutes: 0,
  nightMinutes: 0,
  legalHolidayMinutes: 0,
  scheduledHolidayMinutes: 0,
} as unknown as MonthlyResult;

describe("印刷用の勤務表 要件 H-06", () => {
  it.each([
    ["2027-03", { first: "2027-03-01", last: "2027-03-31" }, "店舗"],
    ["2027-04", { first: "2027-04-01", last: "2027-04-30" }, "開発"],
  ])(
    "AC-H21 %s 分の所属は、その月の分の最後の日の所属で、異動の適用日を過ぎた月から新しい所属になる",
    (month, period, department) => {
      const target = {
        ...testEmployees.find((e) => e.id === "E009")!,
        transfer: {
          effectiveDate: "2027-04-01",
          department: "開発",
          managerId: "E003",
        },
      };
      render(
        <PrintableTimesheet
          target={target}
          month={month}
          period={period}
          style={testWorkStyles[0]!}
          result={emptyResult}
          stageLabel="未確定"
          printedOn="2027-05-01"
          timeOf={() => ""}
          noteOf={() => ""}
          annualLeaveDays={0}
        />,
      );
      const sheet = screen.getByRole("region", { name: "印刷用の勤務表" });
      const label = [...sheet.querySelectorAll("dt")].find(
        (dt) => dt.textContent === "所属",
      );
      expect(label?.nextElementSibling?.textContent).toBe(department);
    },
  );
});
