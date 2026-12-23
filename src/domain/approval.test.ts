import { testEmployees } from "../demo/test-data";
import type { Employee } from "./employee";
import { approverIdsFor, canDecide, deciderIdsFor } from "./approval";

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

describe("代理承認者の期間（D-14）", () => {
  it("AC-D28 期間の日だけ代理承認者が承認者に入り、期間の前と後は上長だけになる", () => {
    const employees = withChanges({
      E008: { delegatePeriod: { from: "2026-12-24", until: "2027-01-05" } },
    });
    expect(approverIdsFor("E009", employees, "2026-12-23")).toEqual(["E008"]);
    expect(approverIdsFor("E009", employees, "2026-12-24")).toEqual([
      "E008",
      "E003",
    ]);
    expect(approverIdsFor("E009", employees, "2027-01-05")).toEqual([
      "E008",
      "E003",
    ]);
    expect(approverIdsFor("E009", employees, "2027-01-06")).toEqual(["E008"]);
  });

  it("AC-D28 終わりの日の無い期間は、始まりの日から後ずっと承認者に入る。期間の無い時は今までどおりいつでも入る（AC-D02）", () => {
    const open = withChanges({
      E008: { delegatePeriod: { from: "2026-12-24" } },
    });
    expect(approverIdsFor("E009", open, "2026-12-23")).toEqual(["E008"]);
    expect(approverIdsFor("E009", open, "2027-06-01")).toEqual([
      "E008",
      "E003",
    ]);
    expect(approverIdsFor("E009", testEmployees, "2020-01-01")).toEqual([
      "E008",
      "E003",
    ]);
  });

  it("AC-D28 上長が退職して期間の外の時は、承認者がいないので人事・労務とシステム管理者が承認する", () => {
    const employees = withChanges({
      E008: {
        retireDate: "2026-12-20",
        delegatePeriod: { from: "2027-01-01", until: "2027-01-05" },
      },
    });
    expect(approverIdsFor("E009", employees, today)).toEqual([]);
    expect(deciderIdsFor("E009", employees, today)).toContain("E002");
  });
});

describe("deciderIdsFor", () => {
  it("L-04 L-20 AC-D18 上長か代理承認者がいれば、その人たちだけが承認する", () => {
    expect(deciderIdsFor("E009", testEmployees, today)).toEqual([
      "E008",
      "E003",
    ]);
  });

  it("L-04 L-20 AC-D18 上長のいない E001 は、人事・労務の E002 が承認する。本人でシステム管理者の E001 は除く", () => {
    expect(deciderIdsFor("E001", testEmployees, today)).toEqual(["E002"]);
  });

  it("L-04 L-20 AC-D18 上長も代理承認者も退職日を過ぎた人は、人事・労務とシステム管理者が承認する。退職日の当日までは上長が承認する", () => {
    const employees = withChanges({
      E008: { retireDate: "2026-12-20" },
      E003: { retireDate: "2026-12-20" },
    });

    expect(deciderIdsFor("E009", employees, today)).toEqual(["E001", "E002"]);
    expect(deciderIdsFor("E009", employees, "2026-12-20")).toEqual([
      "E008",
      "E003",
    ]);
  });

  it("L-04 L-20 AC-D18 退職日を過ぎた人事・労務は承認者に数えない", () => {
    const employees = withChanges({ E002: { retireDate: "2026-12-20" } });

    expect(deciderIdsFor("E001", employees, today)).toEqual([]);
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
