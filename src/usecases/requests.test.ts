import { testEmployees, testMonthlyCloses } from "../demo/test-data";
import {
  approveRequests,
  breakCrossesMidnight,
  correctionDayOf,
  decideRequest,
  isFirstOfTwoSteps,
  proxyTargetsOf,
  RequestRuleError,
  submitRequest,
  withdrawRequest,
  type SubmitInput,
} from "./requests";
import type { PunchKind } from "../domain/punch";
import type { RequestKind } from "../domain/request";
import { RetiredEmployeeError } from "./employment";
import { saveTwoStepApprovalKinds, SettingsRuleError } from "./settings";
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
  it("AC-D31 代理承認者が承認すると、申請と監査ログに代理した上長が残る", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);

    decideRequest(dependencies, decide(id, "E003", "approved"));

    expect(
      dependencies.repositories.requests.list().find((r) => r.id === id),
    ).toMatchObject({ deciderId: "E003", deciderOnBehalfOf: "E008" });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .find((log) => log.action === "request.approved")?.reason,
    ).toBe("上長 E008 の代理として承認");
  });

  it("AC-D31 上長本人が承認した時は、代理と残さない", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, overtime);

    decideRequest(dependencies, decide(id, "E008", "approved", "了解です"));

    const request = dependencies.repositories.requests
      .list()
      .find((r) => r.id === id);
    expect(request?.deciderOnBehalfOf).toBeUndefined();
    expect(
      dependencies.repositories.auditLogs
        .list()
        .find((log) => log.action === "request.approved")?.reason,
    ).toBe("了解です");
  });

  it.each(["202612-12-14", "2026-13-01", "2026-02-30", ""])(
    "AC-D30 無い日付 %s の申請は受け付けない",
    (targetDate) => {
      const dependencies = setup();
      expect(() =>
        submitRequest(dependencies, { ...overtime, targetDate }),
      ).toThrow("日付は、年-月-日の正しい日付で入れてください。");
      expect(dependencies.repositories.requests.list()).toEqual([]);
    },
  );

  it("AC-D30 年が5桁の時刻への打刻修正は受け付けない", () => {
    const dependencies = setup();
    expect(() =>
      submitRequest(dependencies, {
        ...overtime,
        kind: "punchCorrection",
        plannedMinutes: undefined,
        correctedPunch: {
          kind: "clockOut",
          location: "office",
          punchedAt: "+202612-12-14T09:00:00Z",
          replacesPunchId: undefined,
        },
      }),
    ).toThrow("直す時刻は、正しい日付と時刻で入れてください。");
  });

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
    ).toThrow("差し戻す時は、本人に伝えることを書いてください。");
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
    const returned = submitRequest(dependencies, {
      ...overtime,
      reason: "朝の準備",
    });
    const withdrawn = submitRequest(dependencies, {
      ...overtime,
      reason: "片付け",
    });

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
    const second = submitRequest(dependencies, {
      ...overtime,
      reason: "朝の準備",
    });

    withdrawRequest(dependencies, first.id, "E009");
    decideRequest(dependencies, decide(second.id, "E008", "approved"));

    expect(dependencies.repositories.requests.list()[0]?.status).toBe(
      "withdrawn",
    );
    expect(() => withdrawRequest(dependencies, second.id, "E009")).toThrow(
      RequestRuleError,
    );
  });

  it("AC-D39 承認待ちの申請と同じ中身の申請は断る。違う理由、違う中身、取り消した後や承認の後は通す（D-106）", () => {
    const dependencies = setup();
    const first = submitRequest(dependencies, overtime);
    // 申請した後は理由が空になるので、理由が空の同じ中身も、続けて押した分とみなす
    for (const reason of [overtime.reason, ` ${overtime.reason} `, ""]) {
      expect(() =>
        submitRequest(dependencies, { ...overtime, reason }),
      ).toThrow("同じ中身の申請が、もう承認待ちにあります。");
    }
    submitRequest(dependencies, { ...overtime, reason: "朝の準備" });
    submitRequest(dependencies, { ...overtime, plannedMinutes: 90 });
    submitRequest(dependencies, { ...overtime, targetDate: "2026-12-15" });
    expect(dependencies.repositories.requests.list()).toHaveLength(4);

    withdrawRequest(dependencies, first.id, "E009");
    const again = submitRequest(dependencies, overtime);
    decideRequest(dependencies, decide(again.id, "E008", "approved"));
    expect(submitRequest(dependencies, overtime).status).toBe("pending");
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

describe("打刻修正の時刻が、対象の日か次の日か（新-80）", () => {
  /** 日本の時刻で打刻を足す。今は 2026-12-14 9:00 */
  const withPunches = (...punches: readonly [string, PunchKind][]) => {
    const dependencies = setup();
    punches.forEach(([at, kind]) => {
      dependencies.repositories.punches.append({
        id: at,
        employeeId: "E004",
        kind,
        location: "office",
        punchedAt: new Date(`${at}:00+09:00`).toISOString(),
      });
    });
    return dependencies;
  };
  const dayOf = (
    dependencies: ReturnType<typeof setup>,
    targetDate: string,
    time: string,
    {
      kind = "clockOut",
      replacesPunchId,
      chosen,
    }: {
      kind?: PunchKind;
      replacesPunchId?: string;
      chosen?: boolean;
    } = {},
  ) =>
    correctionDayOf(
      dependencies,
      "E004",
      targetDate,
      { kind, location: "office", time, replacesPunchId },
      chosen,
    );

  it("AC-C42 対象の日の出勤より前の時刻の退勤は、次の日とし、対象の日の勤務に入る", () => {
    const night = withPunches(["2026-12-12T22:00", "clockIn"]);
    expect(dayOf(night, "2026-12-12", "06:00")).toEqual({
      nextDay: true,
      workDate: "2026-12-12",
    });
    expect(dayOf(night, "2026-12-12", "23:30")).toEqual({
      nextDay: false,
      workDate: "2026-12-12",
    });
    expect(
      dayOf(night, "2026-12-12", "02:00", { kind: "breakStart" }).nextDay,
    ).toBe(true);
    // 出勤の打刻は、次の日にしない
    expect(
      dayOf(night, "2026-12-12", "21:30", { kind: "clockIn" }).nextDay,
    ).toBe(false);
  });

  it("AC-C42 夜勤が続く時、朝の日を対象の日にした退勤は、次の日にせず、前の日の勤務に入ることが分かる", () => {
    const nights = withPunches(
      ["2026-12-11T22:00", "clockIn"],
      ["2026-12-12T22:00", "clockIn"],
    );
    expect(dayOf(nights, "2026-12-12", "06:00")).toEqual({
      nextDay: false,
      workDate: "2026-12-11",
    });
  });

  it("AC-C42 夜勤が続き、前の夜は退勤で終わっている時は、前の夜の退勤より早い時刻でも、対象の日の勤務の打刻にする", () => {
    const nights = withPunches(
      ["2026-12-11T22:00", "clockIn"],
      ["2026-12-12T07:05", "clockOut"],
      ["2026-12-12T22:00", "clockIn"],
    );
    for (const [time, kind] of [
      ["06:55", "clockOut"],
      ["07:30", "clockOut"],
      ["02:30", "breakStart"],
    ] as const)
      expect(dayOf(nights, "2026-12-12", time, { kind })).toEqual({
        nextDay: true,
        workDate: "2026-12-12",
      });
  });

  it("AC-C42 同じ日に2回出勤する人の、1回目の勤務の休憩と退勤は、次の日にしない", () => {
    const split = withPunches(
      ["2026-12-12T09:00", "clockIn"],
      ["2026-12-12T15:00", "clockIn"],
    );
    for (const [time, kind] of [
      ["10:30", "breakStart"],
      ["12:00", "clockOut"],
    ] as const)
      expect(dayOf(split, "2026-12-12", time, { kind })).toEqual({
        nextDay: false,
        workDate: "2026-12-12",
      });
  });

  it("AC-C42 休憩の終わりを次の日とするのは、0時をまたぐ短い休憩だけ。打ち間違いは次の日にしない", () => {
    expect(breakCrossesMidnight("23:45", "00:45")).toBe(true);
    expect(breakCrossesMidnight("21:00", "01:00")).toBe(true);
    expect(breakCrossesMidnight("12:00", "11:30")).toBe(false);
    expect(breakCrossesMidnight("12:00", "12:00")).toBe(false);
    expect(breakCrossesMidnight("12:00", "13:00")).toBe(false);
  });

  it("AC-C42 まだ来ていない時刻になる時は、次の日にしない", () => {
    const today = withPunches(["2026-12-14T08:00", "clockIn"]);
    expect(dayOf(today, "2026-12-14", "07:00").nextDay).toBe(false);
  });

  it("AC-C42 もう退勤がある時と、次の日の出勤の後になる時は、次の日とし、対象の日の勤務に入らないことが分かる", () => {
    const finished = withPunches(
      ["2026-12-12T22:00", "clockIn"],
      ["2026-12-13T07:00", "clockOut"],
    );
    const twoDays = withPunches(
      ["2026-12-12T22:00", "clockIn"],
      ["2026-12-13T05:00", "clockIn"],
    );
    for (const dependencies of [finished, twoDays])
      expect(dayOf(dependencies, "2026-12-12", "07:30")).toEqual({
        nextDay: true,
        workDate: "2026-12-13",
      });
  });

  it("AC-C42 打刻を置き換える時は、元の打刻に近い方の日とする。24時間に近い勤務でも取り違えない", () => {
    const long = withPunches(
      ["2026-12-12T09:00", "clockIn"],
      ["2026-12-13T10:00", "clockOut"],
    );
    const replacing = { replacesPunchId: "2026-12-13T10:00" };
    expect(dayOf(long, "2026-12-12", "10:30", replacing).nextDay).toBe(true);
    const night = withPunches(
      ["2026-12-12T22:00", "clockIn"],
      ["2026-12-13T00:30", "clockOut"],
    );
    expect(
      dayOf(night, "2026-12-12", "23:50", {
        replacesPunchId: "2026-12-13T00:30",
      }).nextDay,
    ).toBe(false);
  });

  it("AC-C42 利用者が選んだ時は、選んだ日を使う", () => {
    const night = withPunches(["2026-12-12T22:00", "clockIn"]);
    expect(dayOf(night, "2026-12-12", "06:00", { chosen: false }).nextDay).toBe(
      false,
    );
  });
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

  it("AC-C41 0時を越えた退勤は、出勤した日を対象の日にしても直せる。次の日の出勤は対象の日の打刻にできない", () => {
    const dependencies = setup();
    // 土曜の22時に出勤した（試しのデータの E004 は土曜に打刻が無い）
    dependencies.repositories.punches.append({
      id: "in-1212",
      employeeId: "E004",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-12T13:00:00.000Z",
    });
    const base = correctionOf("2026-12-12", "2026-12-13T01:30");

    expect(
      submitRequest(dependencies, {
        ...base,
        correctedPunch: { ...base.correctedPunch!, kind: "clockOut" },
      }).targetDate,
    ).toBe("2026-12-12");
    expect(() =>
      submitRequest(dependencies, {
        ...base,
        correctedPunch: { ...base.correctedPunch!, kind: "clockIn" },
      }),
    ).toThrow("「次の日の打刻」を選ぶか");
  });

  it("AC-C41 次の日の打刻が、次の日の出勤の後か、対象の日に出勤が無い時は、対象の日の勤務に入らないので断る", () => {
    const dependencies = setup();
    // 12-10 と 12-11 の朝に出勤した
    for (const date of ["2026-12-10", "2026-12-11"]) {
      dependencies.repositories.punches.append({
        id: `in-${date}`,
        employeeId: "E004",
        kind: "clockIn",
        location: "office",
        punchedAt: new Date(`${date}T09:00:00+09:00`).toISOString(),
      });
    }
    const late = correctionOf("2026-12-10", "2026-12-11T20:00");
    expect(() =>
      submitRequest(dependencies, {
        ...late,
        correctedPunch: { ...late.correctedPunch!, kind: "clockOut" },
      }),
    ).toThrow("2026-12-11の出勤の後になるため、2026-12-10の勤務に入りません");

    // 土曜の 12-12 は出勤が無い
    const noWork = correctionOf("2026-12-12", "2026-12-13T01:30");
    expect(() =>
      submitRequest(dependencies, {
        ...noWork,
        correctedPunch: { ...noWork.correctedPunch!, kind: "clockOut" },
      }),
    ).toThrow("2026-12-12の勤務に入りません");
    expect(dependencies.repositories.requests.list()).toEqual([]);
  });

  it("AC-C41 D-065 退勤で終わった勤務に、次の日の退勤を足す申請は、次の日の勤務になるので断る。今の退勤を置き換えるなら直せる", () => {
    const dependencies = setup();
    const append = (id: string, kind: "clockIn" | "clockOut", at: string) =>
      dependencies.repositories.punches.append({
        id,
        employeeId: "E004",
        kind,
        location: "office",
        punchedAt: new Date(at).toISOString(),
      });
    append("in-10", "clockIn", "2026-12-10T09:00:00+09:00");
    append("out-10", "clockOut", "2026-12-10T18:00:00+09:00");
    const late = correctionOf("2026-12-10", "2026-12-11T00:30");
    const clockOut = { ...late.correctedPunch!, kind: "clockOut" as const };
    expect(() =>
      submitRequest(dependencies, { ...late, correctedPunch: clockOut }),
    ).toThrow("2026-12-10の勤務が退勤で終わった後になるため");

    submitRequest(dependencies, {
      ...late,
      correctedPunch: { ...clockOut, replacesPunchId: "out-10" },
    });
    expect(dependencies.repositories.requests.list()).toHaveLength(1);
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

    it("AC-C41 AC-G02 出勤した日を対象の日にして翌日の時刻で直す時も、出勤した日の月を締めていれば直せない", () => {
      const dependencies = nightShift();
      const base = correctionOf("2026-11-30", "2026-12-01T07:00", "out-1201");

      expect(() =>
        submitRequest(dependencies, {
          ...base,
          correctedPunch: { ...base.correctedPunch!, kind: "clockOut" },
        }),
      ).toThrow("締め");
      expect(dependencies.repositories.requests.list()).toEqual([]);
    });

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

  describe("対象の日と違う日の退勤の置き換え（D-105）", () => {
    /** E004 が 12/9 と 12/10 に、9時から20時まで働いた */
    function twoDays() {
      const dependencies = setup();
      for (const date of ["2026-12-09", "2026-12-10"]) {
        for (const [kind, time] of [
          ["clockIn", "09:00"],
          ["clockOut", "20:00"],
        ] as const) {
          dependencies.repositories.punches.append({
            id: `${date}-${kind}`,
            employeeId: "E004",
            kind,
            location: "office",
            punchedAt: new Date(`${date}T${time}:00+09:00`).toISOString(),
          });
        }
      }
      return dependencies;
    }
    const wrongTarget: SubmitInput = {
      ...correctionOf("2026-12-09", "2026-12-09T19:30", "2026-12-10-clockOut"),
      correctedPunch: {
        ...correctionOf("2026-12-09", "2026-12-09T19:30").correctedPunch!,
        kind: "clockOut",
        replacesPunchId: "2026-12-10-clockOut",
      },
    };

    it("L-32 AC-D17 次の日の勤務の退勤は置き換えられない。選び直すと申請できる", () => {
      const dependencies = twoDays();
      expect(() => submitRequest(dependencies, wrongTarget)).toThrow(
        "置き換える打刻の日（2026-12-10）が、対象の日（2026-12-09）と違います。「置き換える打刻」を選び直してください。",
      );
      expect(dependencies.repositories.requests.list()).toEqual([]);
      expect(
        submitRequest(dependencies, {
          ...wrongTarget,
          correctedPunch: {
            ...wrongTarget.correctedPunch!,
            replacesPunchId: "2026-12-09-clockOut",
          },
        }).status,
      ).toBe("pending");
    });

    it("L-32 AC-D17 前の版で出された申請は、承認できない", () => {
      const dependencies = twoDays();
      dependencies.repositories.requests.save({
        ...wrongTarget,
        id: "legacy",
        status: "pending",
        requestedAt: "2026-12-10T12:00:00.000Z",
        deciderId: undefined,
        decidedAt: undefined,
        decisionComment: "",
      });
      expect(() =>
        decideRequest(dependencies, decide("legacy", "E003", "approved")),
      ).toThrow("置き換える打刻の日（2026-12-10）");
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

describe("残業と休日出勤の申請の事前と事後（D-12）", () => {
  const clockOut = (dependencies: ReturnType<typeof setup>, at: string) =>
    (
      [
        ["clockIn", "2026-12-14T00:00:00Z"],
        ["clockOut", at],
      ] as const
    ).forEach(([kind, punchedAt]) =>
      dependencies.repositories.punches.append({
        id: `E009-${kind}`,
        employeeId: "E009",
        kind,
        location: "office",
        punchedAt,
      }),
    );

  it("AC-D25: 対象の日の退勤の前に出した残業の申請は事前、ほかの種類の申請には付けない", () => {
    const dependencies = setup();
    expect(submitRequest(dependencies, overtime).timing).toBe("before");
    expect(
      submitRequest(dependencies, {
        ...overtime,
        kind: "remote",
        plannedMinutes: undefined,
      }).timing,
    ).toBeUndefined();
  });

  it("AC-D25: 対象の日の退勤の打刻の後に出した申請と、対象の日より後の日の申請は事後になり、監査ログに残る", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T10:00:00Z",
    );
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    clockOut(dependencies, "2026-12-14T09:30:00Z");
    expect(submitRequest(dependencies, overtime).timing).toBe("after");
    expect(dependencies.repositories.auditLogs.list()[0]?.after).toContain(
      "事後",
    );
    setNow("2026-12-15T01:00:00Z");
    expect(
      submitRequest(dependencies, { ...overtime, targetDate: "2026-12-11" })
        .timing,
    ).toBe("after");
  });
});

describe("AC-D26 上長と人事による代理申請（D-11）", () => {
  it.each(["E008", "E002"])(
    "AC-D26 承認者と人事・労務 %s は本人に代わって申請でき、申請と監査ログに代わりの人が残る",
    (proxyId) => {
      const dependencies = setup();
      const request = submitRequest(dependencies, { ...overtime, proxyId });

      expect(request).toMatchObject({
        applicantId: "E009",
        proxyId,
        status: "pending",
      });
      const [log] = dependencies.repositories.auditLogs.list();
      expect(log).toMatchObject({ action: "request.submit", actorId: proxyId });
      expect(log?.detail).toContain("E009の代わりに申請");
      expect(log?.after).toContain(`代わりに申請${proxyId}`);
    },
  );

  it("AC-D26 代わりに申請した上長は承認できず、代理承認者が承認できる", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, {
      ...overtime,
      proxyId: "E008",
    });
    expect(() =>
      decideRequest(dependencies, decide(id, "E008", "approved")),
    ).toThrow(RequestRuleError);
    decideRequest(dependencies, decide(id, "E003", "approved"));
    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId: "E003" },
    ]);
  });

  it("AC-D26 代わりの人のほかに承認者がいない時は、人事・労務が承認する", () => {
    const dependencies = setup();
    const { id } = submitRequest(dependencies, {
      ...overtime,
      applicantId: "E010",
      proxyId: "E001",
    });
    expect(() =>
      decideRequest(dependencies, decide(id, "E001", "approved")),
    ).toThrow(RequestRuleError);
    decideRequest(dependencies, decide(id, "E002", "approved"));
    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id, status: "approved", deciderId: "E002" },
    ]);
  });

  it("AC-D26 承認者でも人事・労務でもない人は、代わりに申請できない", () => {
    const dependencies = setup();
    expect(() =>
      submitRequest(dependencies, { ...overtime, proxyId: "E001" }),
    ).toThrow("その人の承認者と人事・労務だけ");
    expect(dependencies.repositories.requests.list()).toEqual([]);
  });

  it("AC-D26 本人が自分の番号を代わりの人に入れても、本人の申請として扱う", () => {
    const dependencies = setup();
    const request = submitRequest(dependencies, {
      ...overtime,
      proxyId: "E009",
    });
    expect(request.proxyId).toBeUndefined();
  });

  it("AC-D14 上長が部下に代わって打刻修正を申請すると、申請した人は部下、代わりの人は上長と残り、上長は承認できない", () => {
    const dependencies = setup();
    const request = submitRequest(dependencies, {
      ...correctionOf("2026-12-14", "2026-12-14T08:00"),
      applicantId: "E009",
      proxyId: "E008",
    });

    expect(request).toMatchObject({
      applicantId: "E009",
      proxyId: "E008",
      kind: "punchCorrection",
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log).toMatchObject({ action: "request.submit", actorId: "E008" });
    expect(log?.detail).toContain("E009の代わりに申請");
    expect(() =>
      decideRequest(dependencies, decide(request.id, "E008", "approved")),
    ).toThrow(RequestRuleError);
  });

  it("AC-D15 人事が従業員に代わって休暇を申請すると、承認するのは従業員の上長で、代わりの人として人事が残り、本人の申請になる", () => {
    const dependencies = setup();
    const request = submitRequest(dependencies, {
      applicantId: "E009",
      kind: "leave",
      targetDate: "2026-12-21",
      reason: "",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: "full" },
      proxyId: "E002",
    });

    // 本人の申請の一覧（申請の画面）は、申請した人の番号で選ぶ
    expect(request).toMatchObject({
      applicantId: "E009",
      proxyId: "E002",
      status: "pending",
    });
    expect(dependencies.repositories.auditLogs.list()[0]).toMatchObject({
      actorId: "E002",
    });
    decideRequest(dependencies, decide(request.id, "E008", "approved"));
    expect(dependencies.repositories.requests.list()).toMatchObject([
      { id: request.id, status: "approved", deciderId: "E008" },
    ]);
  });

  it("AC-D26 代わりの人の一覧は、人事・労務は全員、上長は部下だけで、本人を入れない", () => {
    const dependencies = setup();
    const ids = (id: string) =>
      proxyTargetsOf(dependencies, id).map((e) => e.id);
    expect(ids("E008")).toContain("E009");
    expect(ids("E008")).not.toContain("E008");
    expect(ids("E002")).toContain("E009");
    expect(ids("E009")).toEqual([]);
  });
});

describe("まとめて承認 要件 D-10", () => {
  const overtimeOn = (targetDate: string, applicantId = "E009") => ({
    ...overtime,
    applicantId,
    targetDate,
  });

  it("AC-D13 上長が選んだ3件をまとめて承認すると、3件とも承認になり、監査ログに1件ずつ残る", () => {
    const dependencies = setup();
    const ids = ["2026-12-10", "2026-12-11", "2026-12-14"].map(
      (date) => submitRequest(dependencies, overtimeOn(date)).id,
    );

    expect(
      approveRequests(dependencies, "E008", [...ids, ...ids.slice(0, 1)]),
    ).toEqual({ count: 3, firstApproved: 0 });

    expect(
      dependencies.repositories.requests.list().map((r) => r.status),
    ).toEqual(["approved", "approved", "approved"]);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter((log) => log.action === "request.approved")
        .map((log) => log.targetId),
    ).toEqual(ids);
  });

  it("AC-D13 承認できない申請が1件でも混ざると、どれも承認せず、どの申請かを伝える", () => {
    const { dependencies, store } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    const mine = submitRequest(dependencies, overtimeOn("2026-12-10")).id;
    const other = submitRequest(
      dependencies,
      overtimeOn("2026-12-11", "E001"),
    ).id;

    expect(() =>
      store.transaction(() =>
        approveRequests(dependencies, "E008", [mine, other]),
      ),
    ).toThrow(/さんの.*は承認できないので、どれも承認していません。理由：/);

    expect(
      dependencies.repositories.requests.list().map((r) => r.status),
    ).toEqual(["pending", "pending"]);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .some((log) => log.action === "request.approved"),
    ).toBe(false);
  });

  it("AC-D13 1件も選ばないとまとめて承認できない", () => {
    expect(() => approveRequests(setup(), "E008", [])).toThrow(
      "まとめて承認する申請を選んでください。",
    );
  });
});

describe("2段の承認 要件 D-07", () => {
  function twoStepSetup(kinds: readonly RequestKind[] = ["overtime"]) {
    const dependencies = setup();
    const { settings } = dependencies.repositories;
    settings.save({ ...settings.get(), twoStepApprovalKinds: kinds });
    return dependencies;
  }
  const statusOf = (dependencies: ReturnType<typeof setup>, id: string) =>
    dependencies.repositories.requests.list().find((r) => r.id === id);

  it("AC-D29 選んだ種類の申請は、上長が承認すると承認待ちのまま上長の上長に回り、上長の上長が承認すると決まる", () => {
    const dependencies = twoStepSetup();
    const { id } = submitRequest(dependencies, overtime);

    expect(decideRequest(dependencies, decide(id, "E008", "approved"))).toBe(
      "firstApproved",
    );
    expect(statusOf(dependencies, id)).toMatchObject({
      status: "pending",
      firstDeciderId: "E008",
    });
    // 1段目を承認した人は、2段目を承認できない
    expect(() =>
      decideRequest(dependencies, decide(id, "E008", "approved")),
    ).toThrow(RequestRuleError);

    expect(decideRequest(dependencies, decide(id, "E001", "approved"))).toBe(
      "decided",
    );
    expect(statusOf(dependencies, id)).toMatchObject({
      status: "approved",
      deciderId: "E001",
      firstDeciderId: "E008",
    });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter((log) => log.targetId === id)
        .map((log) => log.action),
    ).toEqual(["request.submit", "request.firstApproved", "request.approved"]);
  });

  it("AC-G20 AC-D29 1段目の承認は勤務を変えないので、1段目かどうかを返す。2段目の人には返さない", () => {
    const dependencies = twoStepSetup();
    const request = submitRequest(dependencies, overtime);
    expect(isFirstOfTwoSteps(dependencies, request, "E008")).toBe(true);

    decideRequest(dependencies, decide(request.id, "E008", "approved"));
    const afterFirst = statusOf(dependencies, request.id)!;
    expect(isFirstOfTwoSteps(dependencies, afterFirst, "E001")).toBe(false);
    // 2段の承認にしない種類は、どの人でも1段目にならない
    expect(isFirstOfTwoSteps(twoStepSetup([]), request, "E008")).toBe(false);
  });

  it("AC-D31 2段目を上長の上長の代理承認者が決めると、上長の上長の代理と残る。同じ人が上長の代理でも誤らない", () => {
    const dependencies = twoStepSetup();
    const { employees } = dependencies.repositories;
    // E003 は、上長 E008 の代理承認者で、上長の上長 E001 の代理承認者にもする
    const e001 = employees.list().find((e) => e.id === "E001")!;
    employees.save({ ...e001, delegateId: "E003" });
    const { id } = submitRequest(dependencies, overtime);
    decideRequest(dependencies, decide(id, "E008", "approved"));

    decideRequest(dependencies, decide(id, "E003", "approved"));

    expect(statusOf(dependencies, id)).toMatchObject({
      status: "approved",
      deciderId: "E003",
      deciderOnBehalfOf: "E001",
    });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .find((log) => log.action === "request.approved")?.reason,
    ).toBe("上長 E001 の代理として承認");
  });

  it("AC-D29 2段目の人は差し戻せる", () => {
    const dependencies = twoStepSetup();
    const { id } = submitRequest(dependencies, overtime);
    decideRequest(dependencies, decide(id, "E008", "approved"));

    decideRequest(
      dependencies,
      decide(id, "E001", "returned", "予定を見直して"),
    );

    expect(statusOf(dependencies, id)?.status).toBe("returned");
  });

  it("AC-D29 選んでいない種類と、上長の上長がいない人の申請は1段で決まる", () => {
    const dependencies = twoStepSetup(["leave"]);
    const first = submitRequest(dependencies, overtime);
    expect(
      decideRequest(dependencies, decide(first.id, "E008", "approved")),
    ).toBe("decided");

    const { settings } = dependencies.repositories;
    settings.save({ ...settings.get(), twoStepApprovalKinds: ["overtime"] });
    // E002 の上長は E001 で、E001 には上長がいない
    const second = submitRequest(dependencies, {
      ...overtime,
      applicantId: "E002",
    });
    expect(
      decideRequest(dependencies, decide(second.id, "E001", "approved")),
    ).toBe("decided");
    expect(statusOf(dependencies, second.id)?.status).toBe("approved");
  });

  it("AC-D29 2段目の人が退職した後は、人事・労務かシステム管理者が2段目を承認する", () => {
    const dependencies = twoStepSetup();
    const { id } = submitRequest(dependencies, overtime);
    decideRequest(dependencies, decide(id, "E008", "approved"));
    const employees = dependencies.repositories.employees;
    const e001 = employees.list().find((e) => e.id === "E001")!;
    employees.save({ ...e001, retireDate: "2026-12-01" });

    decideRequest(dependencies, decide(id, "E002", "approved"));

    expect(statusOf(dependencies, id)?.status).toBe("approved");
  });

  it("AC-D29 2段の承認にする種類は、人事・労務とシステム管理者だけが決め、会社のルールの変更として監査ログに残る", () => {
    const dependencies = setup();
    const find = (id: string) =>
      dependencies.repositories.employees.list().find((e) => e.id === id)!;
    expect(() =>
      saveTwoStepApprovalKinds(dependencies, find("E004"), ["overtime"]),
    ).toThrow(SettingsRuleError);

    expect(
      saveTwoStepApprovalKinds(dependencies, find("E002"), [
        "holidayWork",
        "overtime",
        "overtime",
      ]),
    ).toBe(true);
    expect(
      saveTwoStepApprovalKinds(dependencies, find("E002"), [
        "overtime",
        "holidayWork",
      ]),
    ).toBe(false);

    expect(
      dependencies.repositories.settings.get().twoStepApprovalKinds,
    ).toEqual(["overtime", "holidayWork"]);
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      {
        action: "twoStepApprovalChanged",
        before: "なし（すべて1段）",
        after: "残業、休日出勤",
      },
    ]);
  });
});
