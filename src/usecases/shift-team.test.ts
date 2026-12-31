import { testEmployees, testWorkStyles } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { saveShiftMonth } from "./shifts";
import {
  changedDayCountOf,
  changedPartOf,
  saveShiftEdits,
  shiftBandOf,
  shiftHeadcountsOf,
  shiftTeamRowOf,
  shortPatternNamesOf,
} from "./shift-team";
import { createTestDependencies } from "./test-dependencies";

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  testWorkStyles.forEach((w) => dependencies.repositories.workStyles.save(w));
  return dependencies;
}

const pattern = (name: string, startTime: string, endTime: string) => ({
  id: name,
  name,
  startTime,
  endTime,
  breakMinutes: 60,
});

describe("全員のシフトの表", () => {
  it("AC-B44 勤務パターンの短い名前は、はじめの2文字。違う名前が重なる時だけ文字を増やす", () => {
    expect(
      Object.fromEntries(
        shortPatternNamesOf(["早番", "早番", "遅番A", "遅番B", "休"]),
      ),
    ).toEqual({ 早番: "早番", 遅番A: "遅番A", 遅番B: "遅番B", 休: "休" });
    // 2文字で足りる名前は、ほかの名前が長くなっても2文字のまま
    expect(shortPatternNamesOf(["ふつうの日", "長い日"]).get("長い日")).toBe(
      "長い",
    );
  });

  it("AC-B44 色は名前ではなく時間帯で決める。深夜にかかれば深夜、8時より前は早い時間、12時からは昼から", () => {
    expect(shiftBandOf(pattern("夜勤", "22:00", "07:00"))).toBe("night");
    expect(shiftBandOf(pattern("遅番", "14:00", "23:00"))).toBe("night");
    expect(shiftBandOf(pattern("遅番", "13:00", "22:00"))).toBe("late");
    expect(shiftBandOf(pattern("早番", "07:00", "16:00"))).toBe("early");
    expect(shiftBandOf(pattern("日勤", "08:00", "17:00"))).toBe("day");
  });

  it("AC-B44 人ごとに、保存した割り当て、待機、注意、所定の合計を出す", () => {
    const dependencies = setup();
    saveShiftMonth(dependencies, byId("E002"), {
      employeeId: "E009",
      month: "2026-12",
      // 遅番の次の日の早番は、休息が9時間しか空かない
      patternIds: { "2026-12-21": "P2", "2026-12-22": "P1" },
      onCall: { "2026-12-23": true },
    });
    const row = shiftTeamRowOf(dependencies, byId("E009"), "2026-12");
    const dayOf = (date: string) => row.days.find((day) => day.date === date);
    expect(row.days).toHaveLength(31);
    expect(row.scheduledMinutes).toBe(16 * 60);
    expect(dayOf("2026-12-21")).toMatchObject({
      pattern: { name: "遅番" },
      warnings: [],
      holiday: false,
    });
    expect(dayOf("2026-12-22")).toMatchObject({
      pattern: { name: "早番" },
      warnings: ["休息の不足"],
    });
    expect(dayOf("2026-12-23")).toMatchObject({
      pattern: undefined,
      onCall: true,
    });
    expect(dayOf("2026-12-20")?.holiday).toBe(true);
  });

  it("AC-B44 日ごとの人数は、勤務パターンを入れた人を数え、在籍していない日は数えない", () => {
    const dependencies = setup();
    ["E009", "E034"].forEach((employeeId) =>
      saveShiftMonth(dependencies, byId("E002"), {
        employeeId,
        month: "2026-12",
        patternIds: { "2026-12-21": "P1", "2026-12-22": "P1" },
      }),
    );
    const leaving = { ...byId("E034"), retireDate: "2026-12-21" };
    const counts = shiftHeadcountsOf(
      dependencies,
      [byId("E009"), leaving],
      "2026-12",
    );
    expect(counts).toHaveLength(31);
    expect(counts.slice(19, 23)).toEqual([0, 2, 1, 0]);
  });

  it("AC-B45 保存していない変更を重ねて出し、注意、所定の合計、人数も変更の後の形で数える", () => {
    const dependencies = setup();
    const edit = {
      patternIds: { "2026-12-21": "P2", "2026-12-22": "P1", "2026-12-23": "" },
      onCall: { "2026-12-24": true },
    };
    const row = shiftTeamRowOf(dependencies, byId("E009"), "2026-12", edit);
    const changed = row.days.filter((day) => day.changed);
    // 「なし」のままの日は、変更に数えない
    expect(changed.map(({ date }) => date)).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-24",
    ]);
    expect(changed[1]?.warnings).toEqual(["休息の不足"]);
    expect(row.scheduledMinutes).toBe(16 * 60);
    expect(changedDayCountOf(dependencies, byId("E009"), "2026-12", edit)).toBe(
      3,
    );
    expect(
      shiftHeadcountsOf(dependencies, [byId("E009")], "2026-12", {
        E009: edit,
      }).slice(20, 23),
    ).toEqual([1, 1, 0]);
    // 保存はしていない
    expect(
      dependencies.repositories.shiftAssignments.listByEmployee("E009"),
    ).toEqual([]);
  });

  it("AC-B45 保存してある値と違う日だけを控えに残す。元に戻した日は残さない", () => {
    const dependencies = setup();
    const employee = byId("E009");
    const [early] = shiftTeamRowOf(dependencies, employee, "2026-12").patterns;
    saveShiftMonth(dependencies, byId("E002"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-16": early!.id },
      onCall: { "2026-12-17": true },
    });
    expect(
      changedPartOf(dependencies, employee, "2026-12", {
        patternIds: {
          "2026-12-15": "",
          "2026-12-16": early!.id,
          "2026-12-18": early!.id,
        },
        onCall: { "2026-12-15": false, "2026-12-17": false },
      }),
    ).toEqual({
      patternIds: { "2026-12-18": early!.id },
      onCall: { "2026-12-17": false },
    });
  });

  it("AC-B45 全員分をまとめて保存し、決まりに合わない人は、その人の分だけ保存せずに理由を返す", () => {
    const dependencies = setup();
    const { saved, failed } = saveShiftEdits(
      dependencies,
      byId("E002"),
      "2026-12",
      {
        E009: { patternIds: { "2026-12-21": "P1" }, onCall: {} },
        // 1日でも無いパターンがあれば、ほかの日も保存しない
        E034: {
          patternIds: { "2026-12-21": "P1", "2026-12-22": "無い" },
          onCall: {},
        },
      },
    );
    expect(saved).toEqual([{ employeeId: "E009", days: 1 }]);
    expect(failed).toEqual([
      { employeeId: "E034", reason: "勤務パターン 無い はありません。" },
    ]);
    expect(
      ["E009", "E034"].map((id) =>
        dependencies.repositories.shiftAssignments
          .listByEmployee(id)
          .map(({ date }) => date),
      ),
    ).toEqual([["2026-12-21"], []]);
  });

  it("AC-B45 G-02 締めた月の日は変えられず、理由が出る", () => {
    const dependencies = setup();
    dependencies.repositories.monthlyCloses.save({
      id: "E009:2026-12",
      employeeId: "E009",
      month: "2026-12",
      stage: "closed",
      updatedAt: "2026-12-14T00:00:00Z",
      updatedBy: "E002",
    });
    const row = shiftTeamRowOf(dependencies, byId("E009"), "2026-12");
    expect(row.days[0]?.locked).toMatch(/締めた月に入るので/);
  });
});
