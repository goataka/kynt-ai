import { testEmployees } from "../demo/test-data";
import {
  decideRequest,
  RequestRuleError,
  submitRequest,
  withdrawRequest,
  type SubmitInput,
} from "./requests";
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
  it("申請すると承認待ちになり、監査ログが残る", () => {
    const dependencies = setup();

    const request = submitRequest(dependencies, overtime);

    expect(request.status).toBe("pending");
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "request.submit", targetId: request.id },
    ]);
  });

  it.each(["E008", "E003"])("上長と代理承認者 %s は承認できる", (deciderId) => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);

    decideRequest(dependencies, decide(id, deciderId, "approved"));

    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId },
    ]);
  });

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

  it("差し戻しには理由が要る", () => {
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
});
