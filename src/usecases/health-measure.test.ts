import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import {
  discretionaryEmployeesOn,
  HealthMeasureRuleError,
  healthMeasuresFor,
  recordHealthMeasure,
} from "./health-measure";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。日本時間の2026-12-25 12:00。E006 と E040 が裁量労働 */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

describe("L-63 裁量労働の健康・福祉確保措置の記録 要件 C-13", () => {
  it("L-63 AC-C40 人事・労務が、裁量労働の人に行った措置の日と種類を記録し、監査ログに残る。補足は監査ログに入れない", async () => {
    const dependencies = await setup();
    expect(
      discretionaryEmployeesOn(dependencies, "2026-12-20").map(({ id }) => id),
    ).toEqual(["E006", "E040"]);

    const record = recordHealthMeasure(
      dependencies,
      find(dependencies, "E002"),
      {
        employeeId: "E006",
        date: "2026-12-20",
        kind: "compensatoryLeave",
        detail: " 12月26日に特別な休暇 ",
      },
    );

    expect(record).toMatchObject({
      employeeId: "E006",
      date: "2026-12-20",
      kind: "compensatoryLeave",
      detail: "12月26日に特別な休暇",
      recordedById: "E002",
      recordedOn: "2026-12-25",
    });
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.targetId, log.detail]).toEqual([
      "healthMeasure.record",
      "E006",
      "2026-12-20：代償休日か特別な休暇の付与",
    ]);
    expect(healthMeasuresFor(dependencies, find(dependencies, "E002"))).toEqual(
      [record],
    );
  });

  it("L-63 AC-C40 同じ日の同じ措置をもう1度記録しない。違う補足があれば、別の措置として記録する（D-106）", async () => {
    const dependencies = await setup();
    const record = (detail?: string) =>
      recordHealthMeasure(dependencies, find(dependencies, "E002"), {
        employeeId: "E006",
        date: "2026-12-20",
        kind: "healthCheck",
        detail,
      });
    record("午前");
    for (const detail of ["午前", "", undefined]) {
      expect(() => record(detail)).toThrow("もう記録してあります。");
    }
    record("午後");
    expect(
      healthMeasuresFor(dependencies, find(dependencies, "E002")),
    ).toHaveLength(2);
  });

  it("L-63 AC-C40 記録も一覧も人事・労務だけで、上長、経営者、システム管理者、本人には出さない", async () => {
    const dependencies = await setup();
    for (const id of ["E001", "E003", "E006", "E008"]) {
      expect(() =>
        recordHealthMeasure(dependencies, find(dependencies, id), {
          employeeId: "E006",
          date: "2026-12-20",
          kind: "healthCheck",
        }),
      ).toThrow(HealthMeasureRuleError);
    }
    recordHealthMeasure(dependencies, find(dependencies, "E002"), {
      employeeId: "E006",
      date: "2026-12-20",
      kind: "healthCheck",
    });
    for (const id of ["E001", "E003", "E006", "E008"]) {
      expect(healthMeasuresFor(dependencies, find(dependencies, id))).toEqual(
        [],
      );
    }
  });

  it("AC-C40 裁量労働でない人、先の日、知らない種類、長い補足と改行のある補足は記録しない", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    const base = {
      employeeId: "E006",
      date: "2026-12-20",
      kind: "healthCheck",
    };
    for (const [input, message] of [
      [{ ...base, employeeId: "E004" }, "裁量労働の人を選んで"],
      [{ ...base, date: "2026-12-26" }, "今日までの日"],
      [{ ...base, date: "" }, "日を入れて"],
      [{ ...base, kind: "massage" }, "種類を選んで"],
      [{ ...base, detail: "あ".repeat(61) }, "60文字まで"],
      [{ ...base, detail: "1行目\n2行目" }, "1行で"],
    ] as const) {
      expect(() => recordHealthMeasure(dependencies, hr, input)).toThrow(
        message,
      );
    }
    expect(dependencies.repositories.healthMeasures.list()).toEqual([]);
  });
});
