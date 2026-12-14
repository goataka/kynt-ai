import { testEmployees, testMonthlyCloses } from "../demo/test-data";
import {
  approveRequests,
  decideRequest,
  RequestRuleError,
  submitRequest,
  withdrawRequest,
  type SubmitInput,
} from "./requests";
import { RetiredEmployeeError } from "./employment";
import { createTestDependencies } from "./test-dependencies";

const overtime: SubmitInput = {
  applicantId: "E009",
  kind: "overtime",
  targetDate: "2026-12-14",
  reason: "月末の締め",
  correctedPunch: undefined,
  plannedMinutes: 60,
};

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  return dependencies;
}

const decide = (
  requestId: string,
  deciderId: string,
  decision: "approved" | "returned",
  comment = "",
) => ({
  requestId,
  deciderId,
  decision,
  comment,
});

describe("申請と承認", () => {
  it("AC-D01 AC-D06 申請すると承認待ちになり、監査ログが残る", () => {
    const dependencies = setup();

    const request = submitRequest(dependencies, overtime);

    expect(request.status).toBe("pending");
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "request.submit", targetId: request.id },
    ]);
  });

  it.each(["E008", "E003"])(
    "AC-D02 上長と代理承認者 %s は承認できる",
    (deciderId) => {
      const dependencies = setup();
      const { id } = submitRequest(dependencies, overtime);

      decideRequest(dependencies, decide(id, deciderId, "approved"));

      expect(dependencies.repositories.requests.list()).toMatchObject([
        { id, status: "approved", deciderId },
      ]);
    },
  );

  it.each(["E009", "E001"])(
    "本人と関係のない人 %s は承認できない",
    (deciderId) => {
      const dependencies = setup();
      const { id } = submitRequest(dependencies, overtime);

      expect(() =>
        decideRequest(dependencies, decide(id, deciderId, "approved")),
      ).toThrow(RequestRuleError);
    },
  );

  it("AC-D03 差し戻しには理由が要る", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);

    expect(() =>
      decideRequest(dependencies, decide(id, "E008", "returned")),
    ).toThrow(RequestRuleError);
    decideRequest(
      dependencies,
      decide(id, "E008", "returned", "時間を見直して"),
    );
    expect(dependencies.repositories.requests.list()[0]?.status).toBe(
      "returned",
    );
  });

  it("AC-D03 空白だけの理由でも差し戻せず、承認待ちのまま、監査ログにも残らない", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);

    expect(() =>
      decideRequest(dependencies, decide(id, "E008", "returned", "　 ")),
    ).toThrow("差し戻す時はコメントを書いてください。");
    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "pending", deciderId: undefined },
    ]);
    expect(
      dependencies.repositories.auditLogs.list().map(({ action }) => action),
    ).toEqual(["request.submit"]);
  });

  it("AC-D06 承認、差し戻し、取り消しはどれも監査ログに残る", () => {
    const dependencies = setup();
    const approved = submitRequest(dependencies, overtime);
    const returned = submitRequest(dependencies, overtime);
    const withdrawn = submitRequest(dependencies, overtime);

    decideRequest(dependencies, decide(approved.id, "E008", "approved"));
    decideRequest(
      dependencies,
      decide(returned.id, "E008", "returned", "時間を見直して"),
    );
    withdrawRequest(dependencies, withdrawn.id, "E009");

    const actions = dependencies.repositories.auditLogs
      .list()
      .map(({ action, targetId }) => [action, targetId]);
    expect(actions).toEqual(
      expect.arrayContaining([
        ["request.approved", approved.id],
        ["request.returned", returned.id],
        ["request.withdraw", withdrawn.id],
      ]),
    );
  });

  it("本人は承認待ちの申請を取り消せ、承認後は取り消せない", () => {
    const dependencies = setup();
    const first = submitRequest(dependencies, overtime);
    const second = submitRequest(dependencies, overtime);

    withdrawRequest(dependencies, first.id, "E009");
    decideRequest(dependencies, decide(second.id, "E008", "approved"));

    expect(dependencies.repositories.requests.list()[0]?.status).toBe(
      "withdrawn",
    );
    expect(() => withdrawRequest(dependencies, second.id, "E009")).toThrow(
      RequestRuleError,
    );
  });

  it("残業の申請には、1分以上の予定の時間が要る", () => {
    const dependencies = setup();

    expect(() =>
      submitRequest(dependencies, { ...overtime, plannedMinutes: undefined }),
    ).toThrow(RequestRuleError);
    expect(() =>
      submitRequest(dependencies, { ...overtime, plannedMinutes: 0 }),
    ).toThrow(RequestRuleError);
  });

  it("L-32 AC-D04 打刻修正は理由と正しい打刻が要る", () => {
    const dependencies = setup();
    const correction = { ...overtime, kind: "punchCorrection" } as const;

    expect(() =>
      submitRequest(dependencies, { ...correction, reason: " " }),
    ).toThrow(RequestRuleError);
    expect(() => submitRequest(dependencies, correction)).toThrow(
      RequestRuleError,
    );
  });

  it("L-32 AC-D04 正しい打刻があっても、理由が空なら申請できず、何も残さない", () => {
    const dependencies = setup();
    const correction: SubmitInput = {
      applicantId: "E009",
      kind: "punchCorrection",
      targetDate: "2026-12-11",
      reason: "",
      correctedPunch: {
        kind: "clockOut",
        location: "office",
        punchedAt: "2026-12-11T09:00:00.000Z",
        replacesPunchId: undefined,
      },
    };

    expect(() => submitRequest(dependencies, correction)).toThrow(
      new RequestRuleError("打刻修正には理由が必要です。"),
    );
    expect(dependencies.repositories.requests.list()).toEqual([]);
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });
});

/** E004 の打刻修正。時刻は日本の時刻 */
const correctionOf = (
  targetDate: string,
  localDateTime: string,
  replacesPunchId?: string,
): SubmitInput => ({
  applicantId: "E004",
  kind: "punchCorrection",
  targetDate,
  reason: "押し忘れ",
  correctedPunch: {
    kind: "clockIn",
    location: "office",
    punchedAt: new Date(`${localDateTime}:00+09:00`).toISOString(),
    replacesPunchId,
  },
});

describe("打刻修正の時刻 要件 D-02、G-02", () => {
  // 日本時間の2026-12-14 9:00
  it.each([
    ["今日の後の時刻", "2026-12-14", "2026-12-14T09:01"],
    ["先の日", "2026-12-20", "2026-12-20T09:00"],
  ])(
    "L-31 AC-D16 まだ来ていない時刻（%s）には直せず、何も残さない",
    (_, targetDate, localDateTime) => {
      const dependencies = setup();

      expect(() =>
        submitRequest(dependencies, correctionOf(targetDate, localDateTime)),
      ).toThrow("まだ来ていない時刻");
      expect(dependencies.repositories.requests.list()).toEqual([]);
      expect(dependencies.repositories.auditLogs.list()).toEqual([]);
    },
  );

  it("L-31 AC-D16 今の時刻ちょうどまでなら直せる", () => {
    const dependencies = setup();

    expect(
      submitRequest(
        dependencies,
        correctionOf("2026-12-14", "2026-12-14T09:00"),
      ).status,
    ).toBe("pending");
  });

  it("L-31 AC-D16 前の版で申請された、先の時刻の打刻修正は承認できない", () => {
    const dependencies = setup();
    const legacy = correctionOf("2026-12-20", "2026-12-20T09:00");
    dependencies.repositories.requests.save({
      ...legacy,
      id: "legacy",
      status: "pending",
      requestedAt: "2026-12-13T00:00:00.000Z",
      deciderId: undefined,
      decidedAt: undefined,
      decisionComment: "",
    });

    expect(() =>
      decideRequest(dependencies, decide("legacy", "E003", "approved")),
    ).toThrow("まだ来ていない時刻");
    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id: "legacy", status: "pending" },
    ]);
  });

  it("L-32 AC-D17 直す時刻の日が対象の日と違えば、申請できない", () => {
    const dependencies = setup();

    expect(() =>
      submitRequest(
        dependencies,
        correctionOf("2026-12-10", "2026-12-11T09:00"),
      ),
    ).toThrow("対象の日（2026-12-10）と違います");
  });

  it("L-32 AC-D17 AC-G02 対象の日を締めていない日にしても、締めた月の時刻には直せない", () => {
    const dependencies = setup();
    testMonthlyCloses.forEach((c) =>
      dependencies.repositories.monthlyCloses.save(c),
    );

    // 試しのデータで、E004 の2026年11月は締めてある
    expect(() =>
      submitRequest(
        dependencies,
        correctionOf("2026-12-01", "2026-11-30T18:00"),
      ),
    ).toThrow(RequestRuleError);
    expect(dependencies.repositories.requests.list()).toEqual([]);
  });

  it("L-32 AC-D17 日をまたぐ勤務の退勤は、その時刻の日を対象の日にすれば直せる", () => {
    const dependencies = setup();

    expect(
      submitRequest(
        dependencies,
        correctionOf("2026-12-13", "2026-12-13T01:30"),
      ).targetDate,
    ).toBe("2026-12-13");
  });

  describe("L-21 L-32 AC-D17 AC-G02 日をまたぐ勤務の出勤の日が締めた月にある", () => {
    // 試しのデータで、E004 の2026年11月は締めてある。11/30 22:00 に出勤し、12/1 6:00 に退勤した
    const nightShift = () => {
      const dependencies = setup();
      testMonthlyCloses.forEach((c) =>
        dependencies.repositories.monthlyCloses.save(c),
      );
      dependencies.repositories.punches.append({
        id: "in-1130",
        employeeId: "E004",
        kind: "clockIn",
        location: "office",
        punchedAt: "2026-11-30T13:00:00.000Z",
      });
      dependencies.repositories.punches.append({
        id: "out-1201",
        employeeId: "E004",
        kind: "clockOut",
        location: "office",
        punchedAt: "2026-11-30T21:00:00.000Z",
      });
      return dependencies;
    };
    const clockOutAt = (localDateTime: string): SubmitInput => {
      const base = correctionOf("2026-12-01", localDateTime, "out-1201");
      return {
        ...base,
        correctedPunch: { ...base.correctedPunch!, kind: "clockOut" },
      };
    };

    it("L-21 AC-D17 締めた月の日に付く退勤は、締めていない日を対象にしても直せず、何も残さない", () => {
      const dependencies = nightShift();

      expect(() =>
        submitRequest(dependencies, clockOutAt("2026-12-01T08:00")),
      ).toThrow("2026-11-30は締めた月に入る");
      expect(dependencies.repositories.requests.list()).toEqual([]);
      expect(dependencies.repositories.auditLogs.list()).toEqual([]);
    });

    it("L-21 AC-D17 前の版で申請された、締めた月の日に付く退勤の修正は承認できない", () => {
      const dependencies = nightShift();
      dependencies.repositories.requests.save({
        ...clockOutAt("2026-12-01T08:00"),
        id: "legacy",
        status: "pending",
        requestedAt: "2026-12-01T00:00:00.000Z",
        deciderId: undefined,
        decidedAt: undefined,
        decisionComment: "",
      });

      expect(() =>
        decideRequest(dependencies, decide("legacy", "E003", "approved")),
      ).toThrow("2026-11-30は締めた月に入る");
      expect(dependencies.repositories.requests.list()).toMatchObject([
        { id: "legacy", status: "pending" },
      ]);
    });

    it("L-21 AC-D17 締めていない月の日に付く勤務なら、日をまたぐ退勤を直せる", () => {
      const dependencies = nightShift();
      dependencies.repositories.monthlyCloses.save({
        ...testMonthlyCloses.find(
          (c) => c.employeeId === "E004" && c.month === "2026-11",
        )!,
        stage: "open",
      });

      const request = submitRequest(
        dependencies,
        clockOutAt("2026-12-01T08:00"),
      );
      decideRequest(dependencies, decide(request.id, "E003", "approved"));

      expect(dependencies.repositories.requests.list()).toMatchObject([
        { id: request.id, status: "approved" },
      ]);
    });
  });

  it("L-32 AC-D17 置き換える打刻が対象の日のものでなければ、申請できない", () => {
    const dependencies = setup();
    dependencies.repositories.punches.append({
      id: "p-1211",
      employeeId: "E004",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-11T00:00:00.000Z",
    });
    dependencies.repositories.punches.append({
      id: "p-other",
      employeeId: "E005",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-10T00:00:00.000Z",
    });

    expect(() =>
      submitRequest(
        dependencies,
        correctionOf("2026-12-10", "2026-12-10T09:00", "p-1211"),
      ),
    ).toThrow("置き換える打刻の日（2026-12-11）");
    expect(() =>
      submitRequest(
        dependencies,
        correctionOf("2026-12-10", "2026-12-10T09:00", "p-other"),
      ),
    ).toThrow("置き換える打刻が見つかりません");
    expect(
      submitRequest(
        dependencies,
        correctionOf("2026-12-11", "2026-12-11T08:55", "p-1211"),
      ).status,
    ).toBe("pending");
  });
});

describe("退職した上長 要件 D-04、H-01", () => {
  it("AC-D18 上長が退職日を過ぎると、上長は承認できず、代理承認者が承認する", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);
    const manager = testEmployees.find((e) => e.id === "E008")!;
    dependencies.repositories.employees.save({
      ...manager,
      retireDate: "2026-12-13",
    });

    expect(() =>
      decideRequest(dependencies, decide(id, "E008", "approved")),
    ).toThrow(RetiredEmployeeError);
    decideRequest(dependencies, decide(id, "E003", "approved"));

    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId: "E003" },
    ]);
  });

  it("L-04 AC-D18 上長も代理承認者も退職日を過ぎた人の申請は、人事・労務かシステム管理者が承認する。本人は承認できない", () => {
    const dependencies = setup();
    const retire = (id: string) =>
      dependencies.repositories.employees.save({
        ...testEmployees.find((e) => e.id === id)!,
        retireDate: "2026-12-13",
      });
    retire("E008");
    retire("E003");
    const { id } = submitRequest(dependencies, overtime);

    expect(() =>
      decideRequest(dependencies, decide(id, "E005", "approved")),
    ).toThrow("人事・労務かシステム管理者が承認します");
    decideRequest(dependencies, decide(id, "E002", "approved"));

    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId: "E002" },
    ]);
  });

  it("L-04 AC-D18 上長のいない E001 の申請は、人事・労務の E002 が承認でき、本人の E001 は承認できない", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, {
      ...overtime,
      applicantId: "E001",
    });

    expect(() =>
      decideRequest(dependencies, decide(id, "E001", "approved")),
    ).toThrow(RequestRuleError);
    decideRequest(dependencies, decide(id, "E002", "approved"));

    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId: "E002" },
    ]);
  });
});

describe("まとめて承認（D-10）", () => {
  const overtimeOn = (targetDate: string): SubmitInput => ({
    ...overtime,
    targetDate,
  });

  it("AC-D13 D-10 上長が選んだ3件をまとめて承認し、監査ログは1件ずつ残る", () => {
    const dependencies = setup();
    const ids = ["2026-12-14", "2026-12-15", "2026-12-16"].map(
      (date) => submitRequest(dependencies, overtimeOn(date)).id,
    );

    expect(approveRequests(dependencies, "E008", ids)).toBe(3);

    expect(
      dependencies.repositories.requests.list().map(({ status }) => status),
    ).toEqual(["approved", "approved", "approved"]);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter(({ action }) => action === "request.approved")
        .map(({ targetId }) => targetId),
    ).toEqual(ids);
  });

  it("AC-D13 承認できない申請が1件でも混ざると、どれも承認せず、どの申請かを出す", () => {
    const dependencies = setup();
    const mine = submitRequest(dependencies, overtimeOn("2026-12-14")).id;
    // E004 の上長は E003 なので、E008 は承認できない
    const other = submitRequest(dependencies, {
      ...overtimeOn("2026-12-15"),
      applicantId: "E004",
    }).id;

    expect(() => approveRequests(dependencies, "E008", [mine, other])).toThrow(
      /残業 2026-12-15 予定60分 の申請は承認できません。.*まとめて承認はどれも行っていません。/,
    );
    expect(
      dependencies.repositories.requests.list().map(({ status }) => status),
    ).toEqual(["pending", "pending"]);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter(({ action }) => action === "request.approved"),
    ).toEqual([]);
  });

  it("AC-D13 何も選ばずには承認できない", () => {
    const dependencies = setup();

    expect(() => approveRequests(dependencies, "E008", [])).toThrow(
      "まとめて承認する申請を選んでください。",
    );
  });
});
