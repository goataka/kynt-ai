import { loadTestData } from "../demo/test-data";
import { CloseAction, CloseStage } from "../domain/monthly-close";
import type { Dependencies } from "./dependencies";
import { RetiredEmployeeError } from "./employment";
import {
  changeCloseStage,
  closeStageOf,
  sentBackOf,
  CloseRuleError,
  CloseWarningError,
  closesAwaitingApproval,
  closeWarningsOf,
  previousMonthLeftOf,
} from "./monthly-close";
import { recordPunch } from "./punch";
import {
  decideRequest,
  monthsReopenedByApproval,
  submitRequest,
} from "./requests";
import { saveClosingDay } from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 要確認の日を残したまま承認や締めで進める時の理由（AC-G19） */
const passReason = "要確認の日は別に確かめた";

async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

function step(
  dependencies: Dependencies,
  actorId: string,
  action: CloseAction,
  employeeId: string,
  reason?: string,
) {
  changeCloseStage(dependencies, find(dependencies, actorId), {
    warningsAccepted: true,
    action,
    employeeId,
    month: "2026-12",
    reason:
      reason ??
      (action === CloseAction.approve || action === CloseAction.close
        ? passReason
        : undefined),
  });
}

const correction = (targetDate: string) => ({
  applicantId: "E004",
  kind: "punchCorrection" as const,
  targetDate,
  reason: "押し忘れ",
  correctedPunch: {
    kind: "clockOut" as const,
    location: "office" as const,
    punchedAt: `${targetDate}T09:00:00Z`,
    replacesPunchId: undefined,
  },
});

describe("月の締め 要件 G-01、G-02", () => {
  it("AC-G01 本人の確定、上長の承認、人事の締めの順に進み、それぞれ監査ログに残る", async () => {
    const { dependencies } = await setup();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");
    step(dependencies, "E002", CloseAction.close, "E004");

    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(
      CloseStage.closed,
    );
    expect(
      dependencies.repositories.auditLogs
        .list()
        .map((log) => [log.actorId, log.action]),
    ).toEqual([
      ["E004", "monthlyClose.confirm"],
      ["E003", "monthlyClose.approve"],
      ["E002", "monthlyClose.close"],
    ]);
  });

  it("AC-G01 順番は飛ばせない", async () => {
    const { dependencies } = await setup();
    expect(() =>
      step(dependencies, "E003", CloseAction.approve, "E004"),
    ).toThrow(CloseRuleError);
    expect(() => step(dependencies, "E002", CloseAction.close, "E004")).toThrow(
      CloseRuleError,
    );
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(() => step(dependencies, "E002", CloseAction.close, "E004")).toThrow(
      CloseRuleError,
    );
  });

  it("確定は本人だけ、承認は上長か代理承認者だけ、締めは人事・労務かシステム管理者だけができる", async () => {
    const { dependencies } = await setup();
    expect(() =>
      step(dependencies, "E003", CloseAction.confirm, "E004"),
    ).toThrow(CloseRuleError);
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(() =>
      step(dependencies, "E004", CloseAction.approve, "E004"),
    ).toThrow(CloseRuleError);
    expect(() =>
      step(dependencies, "E008", CloseAction.approve, "E004"),
    ).toThrow(CloseRuleError);
    step(dependencies, "E003", CloseAction.approve, "E004");
    expect(() => step(dependencies, "E003", CloseAction.close, "E004")).toThrow(
      CloseRuleError,
    );
  });

  it("上長は確定を差し戻せ、本人はもう一度確定できる", async () => {
    const { dependencies } = await setup();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.sendBack, "E004");
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(CloseStage.open);
    step(dependencies, "E004", CloseAction.confirm, "E004");
  });

  it("AC-G26 差し戻した月に、誰が、いつ、何を伝えたかが残り、本人が確定し直すと消える。監査ログには残る", async () => {
    const { dependencies } = await setup();
    const sentBack = () => sentBackOf(dependencies, "E004", "2026-12");
    const sendBack = (reason?: string) =>
      changeCloseStage(dependencies, find(dependencies, "E003"), {
        action: CloseAction.sendBack,
        employeeId: "E004",
        month: "2026-12",
        reason,
      });
    expect(sentBack()).toBeUndefined();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(sentBack()).toBeUndefined();
    sendBack(" 10日の退勤を直してください ");
    expect(sentBack()).toMatchObject({
      by: "E003",
      comment: "10日の退勤を直してください",
    });
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      action: "monthlyClose.sendBack",
      actorId: "E003",
      reason: "10日の退勤を直してください",
    });
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(sentBack()).toBeUndefined();
    // 何も書かなくても差し戻せ、差し戻されたことは分かる
    sendBack();
    expect(sentBack()).toMatchObject({ by: "E003", comment: "" });
  });

  it("L-20 AC-G01 上長がいない E001 の月は、人事・労務の E002 が承認でき、締めまで進み、締めの監査ログが残る", async () => {
    const { dependencies } = await setup();
    expect(find(dependencies, "E001").managerId).toBeUndefined();
    step(dependencies, "E001", CloseAction.confirm, "E001");

    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E002")).map(
        (c) => [c.employeeId, c.month],
      ),
    ).toContainEqual(["E001", "2026-12"]);
    // 本人はシステム管理者でも自分を承認できない。manager の権限だけの人も承認できない
    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E001")).map(
        (c) => c.employeeId,
      ),
    ).not.toContain("E001");
    expect(() =>
      step(dependencies, "E001", CloseAction.approve, "E001"),
    ).toThrow(CloseRuleError);
    expect(() =>
      step(dependencies, "E003", CloseAction.approve, "E001"),
    ).toThrow(CloseRuleError);

    step(dependencies, "E002", CloseAction.approve, "E001");
    step(dependencies, "E002", CloseAction.close, "E001");

    expect(closeStageOf(dependencies, "E001", "2026-12")).toBe(
      CloseStage.closed,
    );
    expect(
      dependencies.repositories.auditLogs
        .list()
        .map((log) => [log.actorId, log.action, log.targetId, log.after]),
    ).toEqual([
      ["E001", "monthlyClose.confirm", "E001-2026-12", "本人が確定"],
      ["E002", "monthlyClose.approve", "E001-2026-12", "上長が承認"],
      ["E002", "monthlyClose.close", "E001-2026-12", "締め済み"],
    ]);
  });

  it("L-20 AC-G01 上長がいる人の月は、人事・労務でも上長の代わりに承認できない", async () => {
    const { dependencies } = await setup();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(() =>
      step(dependencies, "E002", CloseAction.approve, "E004"),
    ).toThrow(CloseRuleError);
  });

  it("L-20 AC-G01 AC-D18 上長が退職した人の月は、上長がいない人と同じく人事・労務が承認し、退職した上長には出さない", async () => {
    // 日本時間の2026-12-25 12:00。E004 の上長 E003 は代理承認者がいない
    const { dependencies } = await setup();
    dependencies.repositories.employees.save({
      ...find(dependencies, "E003"),
      retireDate: "2026-12-24",
    });
    step(dependencies, "E004", CloseAction.confirm, "E004");

    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E003")).map(
        (c) => c.employeeId,
      ),
    ).not.toContain("E004");
    expect(() =>
      step(dependencies, "E003", CloseAction.approve, "E004"),
    ).toThrow(RetiredEmployeeError);
    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E002")).map(
        (c) => [c.employeeId, c.month],
      ),
    ).toContainEqual(["E004", "2026-12"]);

    step(dependencies, "E002", CloseAction.approve, "E004");

    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(
      CloseStage.approved,
    );
  });

  it("L-20 AC-G01 AC-D18 上長が退職日の当日なら、まだ上長が承認する", async () => {
    const { dependencies } = await setup();
    dependencies.repositories.employees.save({
      ...find(dependencies, "E003"),
      retireDate: "2026-12-25",
    });
    step(dependencies, "E004", CloseAction.confirm, "E004");

    expect(() =>
      step(dependencies, "E002", CloseAction.approve, "E004"),
    ).toThrow(CloseRuleError);
    step(dependencies, "E003", CloseAction.approve, "E004");
  });

  it("上長には、部下の確定した月が承認待ちに出る。試しのデータの E005 の11月", async () => {
    const { dependencies } = await setup();
    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E003")).map(
        (c) => [c.employeeId, c.month],
      ),
    ).toEqual([["E005", "2026-11"]]);
    expect(
      closesAwaitingApproval(dependencies, find(dependencies, "E008")),
    ).toEqual([]);
  });
});

describe("締めた月は変えられない 要件 G-02", () => {
  it("AC-G02 締めた月（試しのデータの E004 の11月）に打刻修正を申請すると、理由を出して断る", async () => {
    const { dependencies } = await setup();
    expect(() => submitRequest(dependencies, correction("2026-11-30"))).toThrow(
      /2026-11-30は締めた月に入るので、変えられません/,
    );
    expect(() =>
      submitRequest(dependencies, correction("2026-12-01")),
    ).not.toThrow();
  });

  it("締める前の承認待ちの申請も、締めた後は承認できない", async () => {
    const { dependencies } = await setup();
    const request = submitRequest(dependencies, correction("2026-12-10"));
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");
    step(dependencies, "E002", CloseAction.close, "E004");

    expect(() =>
      decideRequest(dependencies, {
        requestId: request.id,
        deciderId: "E003",
        decision: "approved",
        comment: "",
      }),
    ).toThrow(CloseRuleError);
  });

  it("締めた月に入る日は打刻できない", async () => {
    const { dependencies } = await setup("2026-12-24T23:00:00Z");
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");
    step(dependencies, "E002", CloseAction.close, "E004");
    expect(() =>
      recordPunch(dependencies, {
        employeeId: "E004",
        kind: "clockIn",
        location: "office",
      }),
    ).toThrow(CloseRuleError);
  });

  it("20日締めなら、12月21日は1月分なので12月を締めても申請できる", async () => {
    const { dependencies } = await setup();
    // 締めた月があると締め日は変えられないので、試しのデータの E004 の11月の締めを先に解除する
    changeCloseStage(dependencies, find(dependencies, "E002"), {
      warningsAccepted: true,
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });
    saveClosingDay(dependencies, find(dependencies, "E002"), 20);
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");
    step(dependencies, "E002", CloseAction.close, "E004");

    expect(() => submitRequest(dependencies, correction("2026-12-20"))).toThrow(
      CloseRuleError,
    );
    expect(() =>
      submitRequest(dependencies, correction("2026-12-21")),
    ).not.toThrow();
  });

  it("AC-G03 人事は理由を書いて締めを解除でき、監査ログに理由が残る。理由が無ければ断る", async () => {
    const { dependencies } = await setup();
    const reopen = (reason: string) =>
      changeCloseStage(dependencies, find(dependencies, "E002"), {
        warningsAccepted: true,
        action: CloseAction.reopen,
        employeeId: "E004",
        month: "2026-11",
        reason,
      });

    expect(() => reopen(" ")).toThrow(CloseRuleError);
    reopen("退勤の打刻の直し漏れ");

    expect(closeStageOf(dependencies, "E004", "2026-11")).toBe(CloseStage.open);
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      actorId: "E002",
      action: "monthlyClose.reopen",
      targetId: "E004-2026-11",
      detail: "退勤の打刻の直し漏れ",
    });
    expect(() =>
      submitRequest(dependencies, correction("2026-11-30")),
    ).not.toThrow();
  });
});

describe("締めた月がある時の締め日 要件 G-02、G-04", () => {
  it("L-21 AC-G05 AC-G02 締めた月（試しのデータの E004 の11月）があると、締め日は変えられず、理由を出す。締めた日は締めたまま", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");
    const logs = dependencies.repositories.auditLogs.list().length;

    expect(() => saveClosingDay(dependencies, e002, 20)).toThrow(
      /締めた月が1件あるので、締め日は変えられません/,
    );
    expect(dependencies.repositories.settings.get().closingDay).toBeUndefined();
    expect(dependencies.repositories.auditLogs.list()).toHaveLength(logs);
    // 20日締めになっていれば、11月21日から30日は12月分になり、締めていない扱いになっていた
    expect(() => submitRequest(dependencies, correction("2026-11-25"))).toThrow(
      CloseRuleError,
    );
  });

  it("L-21 AC-G05 締めを解除すれば、締め日を変えられる", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");
    changeCloseStage(dependencies, e002, {
      warningsAccepted: true,
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });

    saveClosingDay(dependencies, e002, 20);
    expect(dependencies.repositories.settings.get().closingDay).toBe(20);
  });
});

describe("確定、承認、締めの前の知らせ 要件 G-01（D-026）", () => {
  it("L-20 AC-G12 期間の途中の月は、知らせを見ないと確定できず、見れば確定できる", async () => {
    const { dependencies } = await setup("2026-12-15T01:00:00Z");
    const warnings = closeWarningsOf(
      dependencies,
      "E004",
      "2026-12",
      CloseAction.confirm,
    );
    expect(warnings[0]).toContain("まだ終わっていません");
    const confirm = (warningsAccepted: boolean) =>
      changeCloseStage(dependencies, find(dependencies, "E004"), {
        action: CloseAction.confirm,
        employeeId: "E004",
        month: "2026-12",
        warningsAccepted,
      });
    expect(() => confirm(false)).toThrow(CloseWarningError);
    confirm(true);
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(
      CloseStage.confirmed,
    );
  });

  it("L-20 AC-G12 期間が終わっても、記録なしの日が残る月は、日数を添えて知らせる", async () => {
    const { dependencies, setNow } = await setup();
    setNow("2027-01-05T01:00:00Z");
    const warnings = closeWarningsOf(
      dependencies,
      "E001",
      "2026-12",
      CloseAction.confirm,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /「要確認」の日が\d+日あります（うち記録なし\d+日）/,
    );
  });

  it("L-20 AC-G12 まだ期間が始まっていない月は、知らせを見ても確定できない", async () => {
    const { dependencies } = await setup();
    expect(() =>
      changeCloseStage(dependencies, find(dependencies, "E004"), {
        action: CloseAction.confirm,
        employeeId: "E004",
        month: "2027-01",
        warningsAccepted: true,
        reason: passReason,
      }),
    ).toThrow("まだ期間が始まっていない");
  });

  it("AC-G12 差し戻しと締めの解除には知らせを出さない", async () => {
    const { dependencies } = await setup("2026-12-15T01:00:00Z");
    expect(
      closeWarningsOf(dependencies, "E004", "2026-12", CloseAction.sendBack),
    ).toEqual([]);
    expect(
      closeWarningsOf(dependencies, "E004", "2026-12", CloseAction.reopen),
    ).toEqual([]);
  });
});

describe("確定や承認の後の変更 要件 G-01（D-047）", () => {
  const approve = (dependencies: Dependencies, requestId: string) =>
    decideRequest(dependencies, {
      requestId,
      deciderId: "E003",
      decision: "approved",
      comment: "",
    });

  it("L-20 AC-G17 承認した月の勤務を打刻修正で変えると、未確定に戻り、監査ログに残る", async () => {
    const { dependencies } = await setup();
    const request = submitRequest(dependencies, correction("2026-12-10"));
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");

    approve(dependencies, request.id);

    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(CloseStage.open);
    const log = dependencies.repositories.auditLogs
      .list()
      .find((l) => l.action === "monthlyClose.changedAfterConfirm");
    expect(log).toMatchObject({
      actorId: "E003",
      before: "上長が承認",
      after: "未確定",
    });
    expect(log?.detail).toContain("2026-12-10");
    // 戻った後は、本人の確定からやり直せる
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(
      CloseStage.confirmed,
    );
  });

  it("L-20 AC-G17 確定した月も、変われば未確定に戻る。差し戻しでは戻らない", async () => {
    const { dependencies } = await setup();
    const returned = submitRequest(dependencies, correction("2026-12-10"));
    step(dependencies, "E004", CloseAction.confirm, "E004");

    decideRequest(dependencies, {
      requestId: returned.id,
      deciderId: "E003",
      decision: "returned",
      comment: "時刻を確かめてください",
    });
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(
      CloseStage.confirmed,
    );

    const changed = submitRequest(dependencies, correction("2026-12-11"));
    approve(dependencies, changed.id);
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(CloseStage.open);
  });

  it("AC-G20 承認すると未確定に戻る月を、承認の前に返す。確定していない月と、差し戻しでは返さない", async () => {
    const { dependencies } = await setup();
    const request = submitRequest(dependencies, correction("2026-12-10"));
    expect(monthsReopenedByApproval(dependencies, request)).toEqual([]);

    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(monthsReopenedByApproval(dependencies, request)).toEqual([
      { month: "2026-12", stage: CloseStage.confirmed },
    ]);
    step(dependencies, "E003", CloseAction.approve, "E004");
    expect(monthsReopenedByApproval(dependencies, request)).toEqual([
      { month: "2026-12", stage: CloseStage.approved },
    ]);

    // 知らせた月は、承認で実際に未確定に戻る
    approve(dependencies, request.id);
    expect(closeStageOf(dependencies, "E004", "2026-12")).toBe(CloseStage.open);
  });

  it("L-20 AC-G17 期間の途中で確定する時の知らせは、変われば確定をやり直すと伝える", async () => {
    const { dependencies } = await setup("2026-12-15T01:00:00Z");
    const [warning] = closeWarningsOf(
      dependencies,
      "E004",
      "2026-12",
      CloseAction.confirm,
    );
    expect(warning).toContain("未確定に戻り、確定と承認をやり直します");
    expect(warning).not.toContain("締めを解除するまで");
  });
});

describe("代理承認者による月の確定の承認 要件 D-14（D-053）", () => {
  it("AC-D31 代理承認者が月の確定を承認すると、監査ログの理由に代理と残る", async () => {
    const { dependencies } = await setup();
    step(dependencies, "E009", CloseAction.confirm, "E009");
    step(dependencies, "E003", CloseAction.approve, "E009");

    expect(
      dependencies.repositories.auditLogs
        .list()
        .find((log) => log.action === "monthlyClose.approve")?.reason,
    ).toBe(
      "要確認の日が7日あるまま進めた：要確認の日は別に確かめた。上長 E008 の代理として承認",
    );
  });
});

describe("要確認の日を残したまま進める時の理由 要件 G-01（新-46）", () => {
  it("L-20 AC-G19 要確認の日がある月は、理由を書かないと承認も締めもできず、本人の確定は知らせだけで進む", async () => {
    const { dependencies } = await setup();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    expect(() =>
      changeCloseStage(dependencies, find(dependencies, "E003"), {
        warningsAccepted: true,
        action: CloseAction.approve,
        employeeId: "E004",
        month: "2026-12",
        reason: " ",
      }),
    ).toThrow("直さないまま承認を進める理由を書いてください");
    step(
      dependencies,
      "E003",
      CloseAction.approve,
      "E004",
      "打刻漏れは本人に確かめ、来月に直す",
    );
    const log = dependencies.repositories.auditLogs.list().at(-1);
    expect(log?.reason).toMatch(
      /^要確認の日が\d+日あるまま進めた：打刻漏れは本人に確かめ、来月に直す$/,
    );
    expect(() =>
      changeCloseStage(dependencies, find(dependencies, "E002"), {
        warningsAccepted: true,
        action: CloseAction.close,
        employeeId: "E004",
        month: "2026-12",
      }),
    ).toThrow("直さないまま締めを進める理由を書いてください");
  });
});

describe("先月の残り 要件 G-01、G-02", () => {
  const all = [CloseStage.open, CloseStage.confirmed, CloseStage.approved];

  it("AC-K93 月が変わると、先月を確定していない人と、締めていない人を返す", async () => {
    const { dependencies, setNow } = await setup();
    const employees = dependencies.repositories.employees.list();
    step(dependencies, "E004", CloseAction.confirm, "E004");
    setNow("2027-01-04T03:00:00Z");
    const open = previousMonthLeftOf(dependencies, employees, [
      CloseStage.open,
    ]);
    expect(open.month).toBe("2026-12");
    expect(open.employeeIds).toContain("E005");
    expect(open.employeeIds).not.toContain("E004");
    // 確定しただけの人は、まだ締めていない
    expect(
      previousMonthLeftOf(dependencies, employees, all).employeeIds,
    ).toContain("E004");
  });

  it("AC-K93 締めた人、使い始める前の月、その月に在籍していない人は残りに数えない", async () => {
    const { dependencies, setNow } = await setup();
    const employees = dependencies.repositories.employees.list();
    // 試しのデータは 2026-12-01 から使い始めているので、11月は数えない
    expect(previousMonthLeftOf(dependencies, employees, all)).toEqual({
      month: "2026-11",
      employeeIds: [],
    });
    step(dependencies, "E004", CloseAction.confirm, "E004");
    step(dependencies, "E003", CloseAction.approve, "E004");
    step(dependencies, "E002", CloseAction.close, "E004");
    setNow("2027-01-04T03:00:00Z");
    const joinedLater = {
      ...find(dependencies, "E005"),
      hireDate: "2027-01-04",
    };
    expect(
      previousMonthLeftOf(
        dependencies,
        [find(dependencies, "E004"), joinedLater],
        all,
      ).employeeIds,
    ).toEqual([]);
  });
});
