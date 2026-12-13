import { testEmployees } from "../demo/test-data";
import type { Employee } from "./employee";
import { approverIdsFor, canDecide } from "./approval";

const today = "2026-12-21";

/** 試しのデータの架空の人の項目を変えた一覧 */
const withChanges = (changes: Readonly<Record<string, Partial<Employee>>>) =>
  testEmployees.map((e) => ({ ...e, ...changes[e.id] }));

describe("approverIdsFor", () => {
  it("AC-D01 AC-D02 直属の上長と、その代理承認者を返す", () => {
    expect(approverIdsFor("E009", testEmployees, today)).toEqual([
      "E008",
      "E003",
    ]);
  });

  it("上長のいない人には承認者がいない", () => {
    expect(approverIdsFor("E001", testEmployees, today)).toEqual([]);
  });

  it("AC-D18 退職日を過ぎた上長は承認者に数えず、代理承認者が残る", () => {
    const employees = withChanges({ E008: { retireDate: "2026-12-20" } });

    expect(approverIdsFor("E009", employees, today)).toEqual(["E003"]);
    expect(approverIdsFor("E009", employees, "2026-12-20")).toEqual([
      "E008",
      "E003",
    ]);
  });

  it("AC-D18 退職日を過ぎた代理承認者も承認者に数えない", () => {
    const employees = withChanges({ E003: { retireDate: "2026-12-20" } });

    expect(approverIdsFor("E009", employees, today)).toEqual(["E008"]);
  });

  it("AC-D18 上長が退職し、代理承認者もいない時は、申請の承認者がいない", () => {
    const employees = withChanges({ E003: { retireDate: "2026-12-20" } });

    expect(approverIdsFor("E004", employees, today)).toEqual([]);
  });
});

describe("canDecide", () => {
  const request = {
    id: "r1",
    applicantId: "E004",
    kind: "overtime",
    targetDate: "2026-12-18",
    reason: "",
    correctedPunch: undefined,
    status: "pending",
    requestedAt: "2026-12-18T00:00:00.000Z",
    deciderId: undefined,
    decidedAt: undefined,
    decisionComment: "",
  } as const;

  it("AC-D18 退職日を過ぎた上長は、申請を承認できない", () => {
    const employees = withChanges({ E003: { retireDate: "2026-12-20" } });

    expect(canDecide(request, "E003", employees, "2026-12-20")).toBe(true);
    expect(canDecide(request, "E003", employees, today)).toBe(false);
  });
});
