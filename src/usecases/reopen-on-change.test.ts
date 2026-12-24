import { loadTestData } from "../demo/test-data";
import { allowedNextKinds } from "../domain/punch-sequence";
import { CloseAction, CloseStage } from "../domain/monthly-close";
import type { Dependencies } from "./dependencies";
import { designateLeave, withdrawDesignation } from "./leave-designation";
import { planLeave } from "./leave-plan";
import { changeCloseStage, closeStageOf } from "./monthly-close";
import { recordPunch } from "./punch";
import { saveEmployee } from "./employees";
import { saveCalendar, saveClosingDay, saveLeaveTypes } from "./settings";
import { saveWorkStyle } from "./work-styles";
import { saveShiftMonth } from "./shifts";
import { createTestDependencies } from "./test-dependencies";

/** 業務日付は 2026-12-20。12月分の期間の途中で確定する */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

function confirm(dependencies: Dependencies, employeeId: string) {
  changeCloseStage(dependencies, find(dependencies, employeeId), {
    action: CloseAction.confirm,
    employeeId,
    month: "2026-12",
    warningsAccepted: true,
  });
  expect(closeStageOf(dependencies, employeeId, "2026-12")).toBe(
    CloseStage.confirmed,
  );
}

const stageOf = (dependencies: Dependencies, employeeId: string) =>
  closeStageOf(dependencies, employeeId, "2026-12");

describe("L-20 確定した月を変える所ごとに、未確定に戻る（D-047）", () => {
  it("AC-G17 打刻", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    const punches = dependencies.repositories.punches.listByEmployee("E004");
    const [kind] = allowedNextKinds(punches, "2026-12-20");
    recordPunch(dependencies, {
      employeeId: "E004",
      kind: kind!,
      location: "office",
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
  });

  it("AC-G17 年次有給休暇の時季指定と、その取り消し", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    confirm(dependencies, "E007");
    const request = designateLeave(dependencies, hr, {
      employeeId: "E007",
      date: "2026-12-24",
      heardOn: "2026-12-18",
      opinion: "年末なら差し支えないとのこと",
    });
    expect(stageOf(dependencies, "E007")).toBe(CloseStage.open);

    confirm(dependencies, "E007");
    withdrawDesignation(dependencies, hr, request.id, "本人の希望で変える");
    expect(stageOf(dependencies, "E007")).toBe(CloseStage.open);
  });

  it("AC-G17 年次有給休暇の計画的付与", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    planLeave(dependencies, find(dependencies, "E002"), {
      employeeIds: ["E004"],
      date: "2026-12-28",
      agreement: "2026年度 計画年休の協定（2026-04-01締結）",
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
  });

  it("AC-G17 シフトの割り当て", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E009");
    saveShiftMonth(dependencies, find(dependencies, "E008"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-29": "P1" },
    });
    expect(stageOf(dependencies, "E009")).toBe(CloseStage.open);
  });

  it("AC-G17 会社の休日の変更", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    const { calendar } = dependencies.repositories.settings.get();
    saveCalendar(dependencies, find(dependencies, "E002"), {
      ...calendar,
      holidays: [...calendar.holidays, "2026-12-28"],
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
    const log = dependencies.repositories.auditLogs
      .list()
      .find(
        (l) =>
          l.action === "monthlyClose.changedAfterConfirm" &&
          l.targetId.startsWith("E004"),
      );
    expect(log?.detail).toContain("2026-12-28");
  });

  it("AC-G17 休日の曜日の決まりの変更", async () => {
    const dependencies = await setup();
    // 締めた月があると曜日を変えられないので、試しのデータの締めを外す
    const { monthlyCloses } = dependencies.repositories;
    monthlyCloses
      .list()
      .forEach((close) =>
        monthlyCloses.save({ ...close, stage: CloseStage.open }),
      );
    confirm(dependencies, "E004");
    const { calendar } = dependencies.repositories.settings.get();
    saveCalendar(dependencies, find(dependencies, "E002"), {
      ...calendar,
      scheduledHolidayWeekdays: [],
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
  });

  it("D-057 勤務形態の決まりの変更", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    const style = dependencies.repositories.workStyles
      .list()
      .find(({ id }) => id === "W01")!;
    saveWorkStyle(dependencies, find(dependencies, "E002"), {
      ...style,
      startTime: "09:30",
      endTime: "18:30",
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
    const log = dependencies.repositories.auditLogs
      .list()
      .find(
        (l) =>
          l.action === "monthlyClose.changedAfterConfirm" &&
          l.targetId.startsWith("E004"),
      );
    expect(log?.detail).toContain("勤務形態");
  });

  it("D-057 勤務形態の名前だけの変更では、未確定に戻さない", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    const style = dependencies.repositories.workStyles
      .list()
      .find(({ id }) => id === "W01")!;
    saveWorkStyle(dependencies, find(dependencies, "E002"), {
      ...style,
      name: "固定時間（本社）",
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.confirmed);
  });

  it("D-057 従業員の計算に関わる情報の変更", async () => {
    const dependencies = await setup();
    confirm(dependencies, "E004");
    saveEmployee(dependencies, find(dependencies, "E002"), {
      ...find(dependencies, "E004"),
      hourlyWage: 1500,
    });
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
  });

  it("D-057 休暇の種類の有給か無給かの変更", async () => {
    const dependencies = await setup();
    const { requests, settings } = dependencies.repositories;
    const other = settings.get().leaveTypes.find(({ id }) => id !== "annual")!;
    const leave = requests.list().find((r) => r.leave !== undefined)!;
    // 年休でない休暇を取った申請を1件足す
    requests.save({
      ...leave,
      id: "leave-other",
      applicantId: "E004",
      leave: { ...leave.leave!, typeId: other.id },
    });
    const taker = { applicantId: "E004", leave: { typeId: other.id } };
    confirm(dependencies, taker.applicantId);
    const { leaveTypes } = dependencies.repositories.settings.get();
    saveLeaveTypes(
      dependencies,
      find(dependencies, "E002"),
      leaveTypes.map((type) =>
        type.id === taker.leave!.typeId ? { ...type, paid: !type.paid } : type,
      ),
    );
    expect(stageOf(dependencies, taker.applicantId)).toBe(CloseStage.open);
  });

  it("D-057 締め日の変更", async () => {
    const dependencies = await setup();
    // 締めた月があると締め日を変えられないので、試しのデータの締めを外す
    const { monthlyCloses } = dependencies.repositories;
    monthlyCloses
      .list()
      .forEach((close) =>
        monthlyCloses.save({ ...close, stage: CloseStage.open }),
      );
    confirm(dependencies, "E004");
    saveClosingDay(dependencies, find(dependencies, "E002"), 20);
    expect(stageOf(dependencies, "E004")).toBe(CloseStage.open);
  });
});
