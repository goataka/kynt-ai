import { loadTestData } from "../demo/test-data";
import { driverBindingLabel, driverRestLabel } from "../domain/driver-hours";
import { attentionGuidesOf } from "../domain/attention-guide";
import type { Dependencies } from "./dependencies";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf } from "./timesheet";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** 日本の時刻で、出勤と退勤を足す */
const work = (
  dependencies: Dependencies,
  employeeId: string,
  clockIn: string,
  clockOut: string,
) => {
  for (const [kind, local] of [
    ["clockIn", clockIn],
    ["clockOut", clockOut],
  ] as const) {
    dependencies.repositories.punches.append({
      id: `${employeeId}-${kind}-${local}`,
      employeeId,
      kind,
      location: "office",
      punchedAt: new Date(`${local}:00+09:00`).toISOString(),
    });
  }
};

describe("L-52 F-17 トラックの運転者の拘束時間と休息期間の要確認", () => {
  it("L-52 AC-F39 運転の業務の印がある人は、拘束15時間超と休息9時間未満の日が要確認になり、対処の案内がある", async () => {
    const dependencies = await setup();
    const driver = {
      ...find(dependencies, "E002"),
      id: "E099",
      driver: true,
      driverVehicle: "truck" as const,
    };
    dependencies.repositories.employees.save(driver);
    work(dependencies, "E099", "2026-12-14T05:00", "2026-12-14T21:00");
    work(dependencies, "E099", "2026-12-15T05:00", "2026-12-15T14:00");

    const attention = attentionByDateOf(dependencies, driver, "2026-12");
    expect(attention.get("2026-12-14")).toContain(driverBindingLabel);
    expect(attention.get("2026-12-15")).toContain(driverRestLabel);
    const guides = attentionGuidesOf(attention);
    expect(
      guides.find((g) => g.label === driverBindingLabel)?.manager,
    ).toContain("13時間");
    expect(guides.find((g) => g.label === driverRestLabel)?.days).toBe(1);
  });

  it("L-52 AC-F39 運転の業務の印が無い人には、同じ打刻でも出さない", async () => {
    const dependencies = await setup();
    const other = { ...find(dependencies, "E002"), id: "E099", driver: false };
    dependencies.repositories.employees.save(other);
    work(dependencies, "E099", "2026-12-14T05:00", "2026-12-14T21:00");
    work(dependencies, "E099", "2026-12-15T05:00", "2026-12-15T14:00");

    const flags = [
      ...attentionByDateOf(dependencies, other, "2026-12").values(),
    ].flat();
    expect(flags).not.toContain(driverBindingLabel);
    expect(flags).not.toContain(driverRestLabel);
  });

  it.each(["bus", "taxi", undefined] as const)(
    "L-52 AC-F41 運転する車が %s の運転者には、トラックの基準で出さない",
    async (driverVehicle) => {
      const dependencies = await setup();
      const other = {
        ...find(dependencies, "E002"),
        id: "E099",
        driver: true,
        driverVehicle,
      };
      dependencies.repositories.employees.save(other);
      work(dependencies, "E099", "2026-12-14T05:00", "2026-12-14T21:00");
      work(dependencies, "E099", "2026-12-15T05:00", "2026-12-15T14:00");

      const flags = [
        ...attentionByDateOf(dependencies, other, "2026-12").values(),
      ].flat();
      expect(flags).not.toContain(driverBindingLabel);
      expect(flags).not.toContain(driverRestLabel);
    },
  );
});
