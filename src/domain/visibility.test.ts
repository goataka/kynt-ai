import { testEmployees } from "../demo/test-data";
import { timesheetWideRoles, visibleEmployeesOf } from "./visibility";

const visibleTo = (id: string) =>
  visibleEmployeesOf(
    testEmployees.find((e) => e.id === id)!,
    testEmployees,
    timesheetWideRoles,
    "2026-12-14",
  ).map((e) => e.id);

describe("visibleEmployeesOf 要件 J-02", () => {
  it("AC-J01 上長 E008 は、本人と部下の E009、E011 だけが見える", () => {
    expect(visibleTo("E008")).toEqual(["E008", "E009", "E011"]);
  });

  it("E008 の代理承認者の E003 は、自分の部下と E008 の部下が見える", () => {
    expect(visibleTo("E003")).toEqual([
      "E003",
      "E004",
      "E005",
      "E006",
      "E007",
      "E009",
      "E011",
      "E038",
      "E039",
      "E040",
    ]);
  });

  it("従業員は本人だけ、人事・労務と監査は全員が見える", () => {
    expect(visibleTo("E004")).toEqual(["E004"]);
    expect(visibleTo("E002")).toHaveLength(testEmployees.length);
    expect(visibleTo("E010")).toHaveLength(testEmployees.length);
  });
});
