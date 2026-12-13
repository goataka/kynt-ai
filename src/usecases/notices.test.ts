import { loadTestData } from "../demo/test-data";
import { approverIdsFor } from "../domain/approval";
import type { Dependencies } from "./dependencies";
import { noticesFor } from "./notices";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。now は UTC */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** viewerId の人に出る、aboutId の人についての知らせの文 */
const messagesAbout = (
  dependencies: Dependencies,
  viewerId: string,
  aboutId: string,
) =>
  noticesFor(dependencies, find(dependencies, viewerId))
    .filter((n) => n.employeeId === aboutId)
    .map((n) => n.message);

describe("L-32 AC-C14 打刻漏れの知らせ", () => {
  it("L-32 AC-C14 前の日までの打刻漏れは、本人、承認者、人事に知らせ、ほかの人には出さない", async () => {
    const { dependencies } = await setup();
    const missing = (viewerId: string) =>
      messagesAbout(dependencies, viewerId, "E004").filter((m) =>
        m.includes("打刻漏れ"),
      );

    ["E004", "E003", "E002"].forEach((viewerId) => {
      expect(missing(viewerId)).toEqual([
        expect.stringContaining("2026-12-15"),
      ]);
    });
    expect(missing("E005")).toEqual([]);
    expect(missing("E001")).toEqual([]);
  });

  it("L-32 L-33 AC-C14 AC-K08 22時に出勤した夜勤の人には、0時を過ぎても24時間が過ぎるまで知らせない", async () => {
    const { dependencies, setNow } = await setup("2026-12-24T13:00:00Z");
    dependencies.repositories.punches.append({
      id: "night-clockIn",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-24T13:00:00.000Z",
    });
    const missing = () =>
      messagesAbout(dependencies, "E010", "E010").filter((m) =>
        m.includes("打刻漏れ"),
      );

    setNow("2026-12-24T15:30:00Z");
    expect(missing()).toEqual([]);
    setNow("2026-12-25T12:59:00Z");
    expect(missing()).toEqual([]);
    setNow("2026-12-25T13:00:00Z");
    expect(missing()).toEqual([expect.stringContaining("2026-12-24")]);
  });
});

describe("L-04 L-12 AC-F01 AC-F02 AC-E04 知らせを受ける上長は、承認できる人とそろえる", () => {
  it("L-12 AC-E04 E001 は、上長の権限が無くても E003 の承認者として年5日の知らせを受ける", async () => {
    const { dependencies } = await setup("2027-07-01T00:00:00Z");
    expect(
      approverIdsFor(
        "E003",
        dependencies.repositories.employees.list(),
        "2027-07-01",
      ),
    ).toContain("E001");

    expect(messagesAbout(dependencies, "E001", "E003")).toEqual([
      expect.stringContaining("年次有給休暇をあと5日"),
    ]);
  });

  it("L-04 AC-F01 代理承認者の E003 も、E011 の36協定の予告を受ける", async () => {
    const { dependencies } = await setup();
    expect(
      approverIdsFor(
        "E011",
        dependencies.repositories.employees.list(),
        "2026-12-25",
      ),
    ).toEqual(["E008", "E003"]);

    expect(messagesAbout(dependencies, "E003", "E011")).toHaveLength(1);
    expect(messagesAbout(dependencies, "E008", "E011")).toHaveLength(1);
    expect(messagesAbout(dependencies, "E004", "E011")).toEqual([]);
  });

  it("L-04 AC-F01 AC-D18 退職日を過ぎた代理承認者の E003 には、E011 の36協定の予告を出さない", async () => {
    // 日本時間の2026-12-25 12:00
    const { dependencies } = await setup();
    const delegate = dependencies.repositories.employees
      .list()
      .find((e) => e.id === "E003")!;
    dependencies.repositories.employees.save({
      ...delegate,
      retireDate: "2026-12-24",
    });

    expect(messagesAbout(dependencies, "E003", "E011")).toEqual([]);
    expect(messagesAbout(dependencies, "E008", "E011")).toHaveLength(1);
  });

  it("L-04 AC-F07 月80時間を超えた時間は、承認者にも出さない", async () => {
    const { dependencies } = await setup("2026-10-31T03:00:00Z");
    const health = (viewerId: string) =>
      messagesAbout(dependencies, viewerId, "E003").filter((m) =>
        m.includes("80時間を超えました"),
      );

    expect(health("E003")).toHaveLength(1);
    expect(health("E001")).toEqual([]);
  });
});
