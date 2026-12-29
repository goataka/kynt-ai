import { testEmployees } from "../demo/test-data";
import { punchHistory } from "../domain/effective-punches";
import { fieldsOf } from "./input-field";
import { decideRequest, submitRequest, type SubmitInput } from "./requests";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf } from "./timesheet";

// 日本時間の2026-12-14 9:00。12-11（金）に出勤と退勤だけがあり、休憩の打刻が無い
function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  for (const [id, kind, time] of [
    ["in", "clockIn", "09:00"],
    ["out", "clockOut", "18:00"],
  ] as const) {
    dependencies.repositories.punches.append({
      id,
      employeeId: "E004",
      kind,
      location: "office",
      punchedAt: at("2026-12-11", time),
    });
  }
  return dependencies;
}

const at = (date: string, time: string) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();

const breakCorrection = (
  start: string,
  end: string | undefined,
): SubmitInput => ({
  applicantId: "E004",
  kind: "punchCorrection",
  targetDate: "2026-12-11",
  reason: "休憩の打刻を忘れた",
  correctedPunch: {
    kind: "breakStart",
    location: "office",
    punchedAt: at("2026-12-11", start),
    replacesPunchId: undefined,
  },
  breakEndPunch:
    end === undefined
      ? undefined
      : {
          kind: "breakEnd",
          location: "office",
          punchedAt: at("2026-12-11", end),
          replacesPunchId: undefined,
        },
});

const employee = testEmployees.find(({ id }) => id === "E004")!;
const flagsOn = (dependencies: ReturnType<typeof setup>) =>
  attentionByDateOf(dependencies, employee, "2026-12").get("2026-12-11") ?? [];

describe("休憩の始まりと終わりを1つの申請で直す PURE P-4", () => {
  it("L-32 AC-D33 休憩の始まりと終わりを1つの申請で出し、1回の承認で休憩不足が消える。元の打刻は残る", () => {
    const dependencies = setup();
    expect(flagsOn(dependencies)).toContain("休憩不足");

    const { id } = submitRequest(
      dependencies,
      breakCorrection("12:00", "13:00"),
    );
    decideRequest(dependencies, {
      requestId: id,
      deciderId: "E003",
      decision: "approved",
      comment: "",
    });

    expect(flagsOn(dependencies)).not.toContain("休憩不足");
    expect(dependencies.repositories.requests.list()).toHaveLength(1);
    expect(
      punchHistory(
        "E004",
        dependencies.repositories.punches.listByEmployee("E004"),
        dependencies.repositories.requests.list(),
      ).map(({ kind, used }) => [kind, used]),
    ).toEqual([
      ["clockIn", true],
      ["breakStart", true],
      ["breakEnd", true],
      ["clockOut", true],
    ]);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .find((log) => log.action === "request.submit")?.after,
    ).toContain("休憩の終了 2026-12-11 13:00");
  });

  it("L-32 AC-D33 承認の前は、休憩の始まりも終わりも計算に使わない", () => {
    const dependencies = setup();

    submitRequest(dependencies, breakCorrection("12:00", "13:00"));

    expect(flagsOn(dependencies)).toContain("休憩不足");
  });

  it.each([
    ["始まりと同じ時刻", "12:00", "12:00"],
    ["始まりより前", "12:00", "11:30"],
  ])(
    "L-32 AC-D33 休憩の終わりが%sなら申請できず、終わりの欄のそばに出す",
    (_, start, end) => {
      const dependencies = setup();

      let error: unknown;
      try {
        submitRequest(dependencies, breakCorrection(start, end));
      } catch (caught) {
        error = caught;
      }
      expect(String(error)).toContain("休憩の始まりより後の時刻");
      expect(fieldsOf(error)).toEqual(["breakEndPunch"]);
      expect(dependencies.repositories.requests.list()).toEqual([]);
    },
  );

  it("L-32 AC-D33 休憩の終わりがまだ来ていない時刻なら申請できない", () => {
    const dependencies = setup();
    const input = {
      ...breakCorrection("08:00", "08:30"),
      targetDate: "2026-12-14",
      correctedPunch: {
        ...breakCorrection("08:00", undefined).correctedPunch!,
        punchedAt: at("2026-12-14", "08:00"),
      },
      breakEndPunch: {
        ...breakCorrection("08:00", "08:30").breakEndPunch!,
        punchedAt: at("2026-12-14", "09:30"),
      },
    };

    expect(() => submitRequest(dependencies, input)).toThrow(
      "まだ来ていない時刻",
    );
  });

  it("L-32 AC-D33 休憩の終わりは、休憩開始を直す申請にだけ付けられる", () => {
    const dependencies = setup();
    const input = breakCorrection("12:00", "13:00");

    expect(() =>
      submitRequest(dependencies, {
        ...input,
        correctedPunch: { ...input.correctedPunch!, kind: "clockIn" },
      }),
    ).toThrow("休憩開始を直す申請にだけ");
  });

  it("L-32 AC-D33 休憩の終わりを入れなければ、今までどおり始まりだけを直す", () => {
    const dependencies = setup();

    const request = submitRequest(
      dependencies,
      breakCorrection("12:00", undefined),
    );

    expect(request.breakEndPunch).toBeUndefined();
  });
});
