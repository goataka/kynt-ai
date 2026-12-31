import {
  loadTestData,
  testStartedOn,
  testDataMonthEnd,
} from "../demo/test-data";
import { expiredDaysOf, LeaveUnit } from "../domain/leave";
import { leaveSummaryOf } from "./leave";
import { fiveDayProgressOf } from "./leave-designation";
import { noticesFor } from "./notices";
import { monthlyTimesheetOf } from "./timesheet";
import {
  decideRequest,
  RequestRuleError,
  submitRequest,
  withdrawRequest,
} from "./requests";
import type { Dependencies } from "./dependencies";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態を作る。now は業務日付の前日15時（UTC） */
async function setup(now: string) {
  const { dependencies, store, setNow } = createTestDependencies(now);
  // 2027年より後の時点を試す時も、2026年12月の日付のまま読み込む。D-014
  await loadTestData(
    store,
    new Date(now < testDataMonthEnd ? now : testDataMonthEnd),
  );
  return { dependencies, setNow };
}

describe("L-11 年次有給休暇の使い方", () => {
  const find = (dependencies: Dependencies, id: string) =>
    dependencies.repositories.employees.list().find((e) => e.id === id)!;

  it("AC-E01、AC-E03 E007 は10日付与され、半休2回で残りが9日", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
    expect(summary.grants).toEqual([
      { grantDate: "2026-10-01", days: 10, expiresOn: "2028-10-01" },
    ]);
    expect(summary.balance.remaining).toBe(9);
    expect(summary.fiveDays[0]?.takenDays).toBe(1);
  });

  it("L-14 AC-E18 週3日、1日6時間の勤務形態の人は、基準日に比例付与の5日", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const w02 = dependencies.repositories.workStyles
      .list()
      .find(({ id }) => id === "W02")!;
    dependencies.repositories.workStyles.save({ ...w02, weeklyWorkDays: 3 });
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
    expect(summary.grants).toEqual([
      {
        grantDate: "2026-10-01",
        days: 5,
        proportional: true,
        expiresOn: "2028-10-01",
      },
    ]);
    expect(summary.fiveDays).toEqual([]);
  });

  it("AC-E02 E004 は2026-10-01に12日付与される", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E004"));
    expect(summary.grants.at(-1)).toMatchObject({
      grantDate: "2026-10-01",
      days: 12,
    });
  });

  it("L-11 AC-E06、AC-E13 管理監督者 E001 にも、2025-10-01と2026-10-01に各20日付与する", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E001"));
    expect(
      summary.grants
        .filter((g) => g.grantDate >= "2025-10-01")
        .map((g) => [g.grantDate, g.days]),
    ).toEqual([
      ["2025-10-01", 20],
      ["2026-10-01", 20],
    ]);
    expect(summary.fiveDays.map((s) => s.grantDate)).toEqual(["2026-10-01"]);
  });

  it("L-15 AC-E08、AC-E09 E002 は繰り越した分から使い、2024年の付与分の残り6日が2026-10-01に消える", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E002"));
    const grant2024 = summary.grants.find((g) => g.grantDate === "2024-10-01")!;
    expect(
      expiredDaysOf(grant2024, summary.grants, summary.taken, "2026-12-20"),
    ).toBe(6);
    expect(
      summary.balance.grants.map((g) => [g.grantDate, g.remaining]),
    ).toEqual([
      ["2025-10-01", 20],
      ["2026-10-01", 20],
    ]);
    expect(summary.balance.remaining).toBe(40);
  });

  // AC-E07 のうち「育児休業の期間を出勤とみなす」は、出勤率を計算する時の基準（AC-E11）。実証版は出勤率を計算せず、休業の期間も持たないので、ここでは付与の日数だけを確かめる
  it("L-11 AC-E07 2022-10-01入社の E005 に、2026-04-01に14日付与する（育児休業を出勤とみなす部分は、出勤率を計算しないため対象外）", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E005"));
    expect(
      summary.grants.find((g) => g.grantDate === "2026-04-01"),
    ).toMatchObject({ days: 14 });
  });

  it("勤務表に休暇と、月の有休取得日数が出る元のデータを返す", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const { leaves } = monthlyTimesheetOf(
      dependencies,
      find(dependencies, "E007"),
      "2026-12",
    );
    expect(leaves).toEqual([
      { date: "2026-12-17", typeId: "annual", unit: LeaveUnit.morning },
      { date: "2026-12-18", typeId: "annual", unit: LeaveUnit.afternoon },
    ]);
  });

  it("使い始めた日より前に終わった年5日の期間は判定しない", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    expect(dependencies.repositories.settings.get().startedOn).toBe(
      testStartedOn,
    );
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E004"));
    expect(summary.fiveDays.map((s) => s.grantDate)).toEqual(["2026-10-01"]);
  });

  it("残りを超える年次有給休暇は申請できない。承認待ちも数える", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    const apply = (targetDate: string) =>
      submitRequest(dependencies, {
        applicantId: "E007",
        kind: "leave",
        targetDate,
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: LeaveUnit.full },
      });
    [
      "2027-01-04",
      "2027-01-05",
      "2027-01-06",
      "2027-01-07",
      "2027-01-08",
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
    ].forEach(apply);
    expect(() => apply("2027-01-18")).toThrow(RequestRuleError);
  });

  describe("L-15 AC-E28 承認済みの予定を引いた残り", () => {
    const apply = (
      dependencies: Dependencies,
      targetDate: string,
      unit: LeaveUnit = LeaveUnit.full,
    ) =>
      submitRequest(dependencies, {
        applicantId: "E007",
        kind: "leave",
        targetDate,
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit },
      });
    const approve = (dependencies: Dependencies, requestId: string) =>
      decideRequest(dependencies, {
        requestId,
        deciderId: "E003",
        decision: "approved",
        comment: "",
      });

    it("AC-E28 先の日の承認済みの休暇は予定を引いた残りから引き、年5日の数とそろう。承認待ちはどちらにも入れない", async () => {
      const { dependencies } = await setup("2026-12-20T00:00:00Z");
      approve(
        dependencies,
        apply(dependencies, "2026-12-25", LeaveUnit.afternoon).id,
      );
      apply(dependencies, "2027-01-04");

      const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
      expect(summary.balance.remaining).toBe(9);
      expect(summary.planned.remaining).toBe(8.5);
      expect(summary.planned.plannedDays).toBe(0.5);
      expect(summary.pendingDays).toBe(1);
      // 年5日の取得は今日までの日だけを数え、先の予定は別に数える（AC-E29、D-024）
      expect(summary.fiveDays[0]?.takenDays).toBe(1);
      expect(summary.fiveDays[0]?.plannedDays).toBe(0.5);
      expect(
        summary.grants[0]!.days -
          summary.fiveDays[0]!.takenDays -
          summary.fiveDays[0]!.plannedDays,
      ).toBe(summary.planned.remaining);
    });

    it("AC-E28 次の付与の日をまたぐ承認済みの予定は、今の付与から先に引き、足りない分を次の付与から引く", async () => {
      const { dependencies } = await setup("2026-12-20T00:00:00Z");
      const ids = [
        "2027-01-04",
        "2027-01-05",
        "2027-01-06",
        "2027-01-07",
        "2027-01-08",
        "2027-01-12",
        "2027-01-13",
        "2027-01-14",
        "2027-10-04",
        "2027-10-05",
      ].map((date) => apply(dependencies, date).id);
      ids.forEach((id) => approve(dependencies, id));

      const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
      expect(summary.balance.remaining).toBe(9);
      expect(summary.planned.remaining).toBe(0);
      expect(summary.planned.plannedDays).toBe(10);
      expect(summary.planned.fromFutureGrants).toBe(1);
      expect(summary.pendingDays).toBe(0);
    });
  });

  it("無い休暇の種類では申請できない", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    expect(() =>
      submitRequest(dependencies, {
        applicantId: "E007",
        kind: "leave",
        targetDate: "2027-01-04",
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "nothing", unit: LeaveUnit.full },
      }),
    ).toThrow(RequestRuleError);
  });
});

describe("L-12 AC-E04 年5日の知らせ", () => {
  const find = (dependencies: Dependencies, id: string) =>
    dependencies.repositories.employees.list().find((e) => e.id === id)!;
  const aboutE007 = (dependencies: Dependencies, viewerId: string) =>
    noticesFor(dependencies, find(dependencies, viewerId)).filter(
      (n) => n.employeeId === "E007",
    );

  it("期限の3か月前より前は知らせない", async () => {
    const { dependencies } = await setup("2027-06-30T00:00:00Z");
    expect(aboutE007(dependencies, "E007")).toEqual([]);
  });

  it("期限の3か月前を過ぎて5日に足りないと、本人、上長、人事に知らせる", async () => {
    const { dependencies } = await setup("2027-07-01T00:00:00Z");
    ["E007", "E003", "E002"].forEach((viewerId) => {
      expect(aboutE007(dependencies, viewerId)).toEqual([
        expect.objectContaining({
          level: "warning",
          message: expect.stringContaining("あと4日、2027-09-30まで"),
        }),
      ]);
    });
    expect(aboutE007(dependencies, "E004")).toEqual([]);
    expect(aboutE007(dependencies, "E008")).toEqual([]);
  });

  it("期限を過ぎて5日に足りないと、取れていないと知らせる", async () => {
    const { dependencies } = await setup("2027-10-01T00:00:00Z");
    expect(aboutE007(dependencies, "E002")).toEqual([
      expect.objectContaining({ level: "violation" }),
    ]);
  });
});

describe("同じ日に重なる休暇（D-107）", () => {
  const now = "2026-12-14T00:00:00Z";
  const submit = (
    dependencies: Dependencies,
    unit: LeaveUnit,
    reason: string,
    targetDate = "2026-12-21",
  ) =>
    submitRequest(dependencies, {
      applicantId: "E004",
      kind: "leave",
      targetDate,
      reason,
      correctedPunch: undefined,
      leave: { typeId: "annual", unit },
    });
  const approve = (dependencies: Dependencies, requestId: string) =>
    decideRequest(dependencies, {
      requestId,
      deciderId: "E003",
      decision: "approved",
      comment: "",
    });
  const summaryOf = (dependencies: Dependencies) =>
    leaveSummaryOf(
      dependencies,
      dependencies.repositories.employees
        .list()
        .find(({ id }) => id === "E004")!,
      "2026-12-31",
    );

  it("L-11 AC-E48 全日の休暇がある日には、理由を変えても重ねて申請できない。承認の後も同じ", async () => {
    const { dependencies } = await setup(now);
    const first = submit(dependencies, LeaveUnit.full, "私用");
    for (const unit of [LeaveUnit.full, LeaveUnit.morning]) {
      expect(() => submit(dependencies, unit, "通院")).toThrow(
        "2026-12-21には、承認待ちの年次有給休暇（全日）の申請があります。",
      );
    }
    approve(dependencies, first.id);
    expect(() => submit(dependencies, LeaveUnit.full, "通院")).toThrow(
      "2026-12-21には、承認された年次有給休暇（全日）があります。",
    );
  });

  it("L-11 AC-E48 半休は、午前と午後なら同じ日に取れ、同じ半分は重ねられない", async () => {
    const { dependencies } = await setup(now);
    submit(dependencies, LeaveUnit.morning, "私用");
    expect(() => submit(dependencies, LeaveUnit.morning, "通院")).toThrow(
      RequestRuleError,
    );
    expect(submit(dependencies, LeaveUnit.afternoon, "通院").status).toBe(
      "pending",
    );
  });

  it("L-11 L-12 AC-E48 承認された午前と午後の半休は、2件とも残り、合わせて1日と数える", async () => {
    const { dependencies } = await setup(now);
    const before = summaryOf(dependencies);
    const halves = [LeaveUnit.morning, LeaveUnit.afternoon].map((unit) =>
      submit(dependencies, unit, unit),
    );
    expect(summaryOf(dependencies).pendingDays).toBe(before.pendingDays + 1);
    halves.forEach(({ id }) => approve(dependencies, id));
    const after = summaryOf(dependencies);
    expect(after.pendingDays).toBe(before.pendingDays);
    expect(after.balance.remaining).toBe(before.balance.remaining - 1);
    expect(after.fiveDays.at(-1)!.takenDays).toBe(
      before.fiveDays.at(-1)!.takenDays + 1,
    );
    expect(after.taken.filter(({ date }) => date === "2026-12-21")).toEqual([
      { date: "2026-12-21", typeId: "annual", unit: "morning" },
      { date: "2026-12-21", typeId: "annual", unit: "afternoon" },
    ]);
  });

  it("L-11 AC-E48 半休と時間単位は、同じ日に取れ、両方を残りから引く。年5日には時間単位を入れない", async () => {
    const { dependencies } = await setup(now);
    const { settings } = dependencies.repositories;
    settings.save({
      ...settings.get(),
      hourlyAnnualLeaveAgreement: "2026年4月1日の協定",
    });
    const before = summaryOf(dependencies);
    approve(dependencies, submit(dependencies, LeaveUnit.morning, "通院").id);
    approve(
      dependencies,
      submitRequest(dependencies, {
        applicantId: "E004",
        kind: "leave",
        targetDate: "2026-12-21",
        reason: "学校の行事",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: LeaveUnit.hours, hours: 2 },
      }).id,
    );
    const after = summaryOf(dependencies);
    // 半日と、8時間のうち2時間
    expect(after.balance.remaining).toBe(before.balance.remaining - 0.75);
    expect(after.fiveDays.at(-1)!.takenDays).toBe(
      before.fiveDays.at(-1)!.takenDays + 0.5,
    );
  });

  it("L-11 AC-E48 半休と時間単位を合わせて、1日分を超えて申請も承認もできない。ちょうど1日分までは取れる", async () => {
    const { dependencies } = await setup(now);
    const { requests, settings } = dependencies.repositories;
    settings.save({
      ...settings.get(),
      hourlyAnnualLeaveAgreement: "2026年4月1日の協定",
    });
    const hours = (count: number, reason: string, targetDate = "2026-12-21") =>
      submitRequest(dependencies, {
        applicantId: "E004",
        kind: "leave",
        targetDate,
        reason,
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: LeaveUnit.hours, hours: count },
      });
    const excess = "の休暇を合わせると、1日分（8時間）を超えます。";
    hours(6, "通院");
    expect(() => hours(3, "学校の行事")).toThrow(`2026-12-21${excess}`);
    expect(() => submit(dependencies, LeaveUnit.morning, "私用")).toThrow(
      excess,
    );
    const second = hours(2, "学校の行事");

    submit(dependencies, LeaveUnit.morning, "私用", "2026-12-22");
    expect(() => hours(5, "通院", "2026-12-22")).toThrow(excess);
    expect(hours(4, "通院", "2026-12-22").status).toBe("pending");

    // 前の版で出された、合わせて1日分を超える申請は、2件目を承認できない
    requests.save({
      ...second,
      leave: { typeId: "annual", unit: LeaveUnit.hours, hours: 6 },
    });
    approve(
      dependencies,
      requests
        .list()
        .find((r) => r.targetDate === "2026-12-21" && r.id !== second.id)!.id,
    );
    expect(() => approve(dependencies, second.id)).toThrow(excess);
  });

  it("L-12 AC-E48 前の版で同じ日に2件出されて承認待ちの年休は、年5日の申請中にも1日と数える", async () => {
    const { dependencies } = await setup(now);
    const progressOf = () =>
      fiveDayProgressOf(
        dependencies,
        dependencies.repositories.employees
          .list()
          .find(({ id }) => id === "E004")!,
      ).at(-1)!;
    const before = progressOf();
    const first = submit(dependencies, LeaveUnit.full, "私用");
    dependencies.repositories.requests.save({ ...first, id: "second" });
    expect(progressOf().pendingDays).toBe(before.pendingDays + 1);
    expect(progressOf().shortage).toBe(before.shortage - 1);
  });

  it("L-11 AC-E49 休日には、全日、半日、時間単位のどれでも年次有給休暇を申請できない", async () => {
    const { dependencies } = await setup(now);
    const { settings } = dependencies.repositories;
    settings.save({
      ...settings.get(),
      hourlyAnnualLeaveAgreement: "2026年4月1日の協定",
    });
    const holiday =
      "2026-12-20は休日なので、年次有給休暇を取る日になりません。";
    for (const unit of [LeaveUnit.full, LeaveUnit.morning]) {
      expect(() => submit(dependencies, unit, "私用", "2026-12-20")).toThrow(
        holiday,
      );
    }
    expect(() =>
      submitRequest(dependencies, {
        applicantId: "E004",
        kind: "leave",
        targetDate: "2026-12-20",
        reason: "通院",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: LeaveUnit.hours, hours: 2 },
      }),
    ).toThrow(holiday);
  });

  it("L-11 AC-E49 振替で出勤日にした休日は年次有給休暇を取れ、振替で休みにした日は取れない。振替の承認より前に出した年休は、承認の時に次にすることを示して断る", async () => {
    const { dependencies } = await setup(now);
    const swap = submitRequest(dependencies, {
      applicantId: "E004",
      kind: "holidaySwap",
      targetDate: "2026-12-19",
      swapDate: "2026-12-22",
      reason: "棚卸し",
      correctedPunch: undefined,
    });
    // 振替が承認されるまでは、今の区分のとおり
    const early = submit(dependencies, LeaveUnit.full, "私用", "2026-12-22");
    expect(() =>
      submit(dependencies, LeaveUnit.full, "私用", "2026-12-19"),
    ).toThrow("休日なので");
    approve(dependencies, swap.id);

    expect(
      submit(dependencies, LeaveUnit.full, "私用", "2026-12-19").status,
    ).toBe("pending");
    expect(() => approve(dependencies, early.id)).toThrow(
      "差し戻して、本人に働く日で出し直してもらってください。",
    );
    decideRequest(dependencies, {
      requestId: early.id,
      deciderId: "E003",
      decision: "returned",
      comment: "振替で休みになりました",
    });
    expect(() =>
      submit(dependencies, LeaveUnit.full, "私用", "2026-12-22"),
    ).toThrow("休日なので");
  });

  it.each([
    ["シフト", "E009", "2026-12-21"],
    ["1か月単位の変形", "E036", "2026-12-16"],
    ["1年単位の変形", "E025", "2026-12-16"],
  ])(
    "L-11 L-16 AC-E49 AC-D40 %sの人も、振替で出勤日にした日は年次有給休暇を取れ、休みにした日は申請も承認もできない（D-108）",
    async (_, applicantId, workday) => {
      const { dependencies } = await setup("2026-12-10T00:00:00Z");
      const deciderId = dependencies.repositories.employees
        .list()
        .find(({ id }) => id === applicantId)!.managerId!;
      const holiday = "2026-12-19";
      const ask = (targetDate: string) =>
        submitRequest(dependencies, {
          applicantId,
          kind: "leave",
          targetDate,
          reason: "私用",
          correctedPunch: undefined,
          leave: { typeId: "annual", unit: LeaveUnit.full },
        });
      const decide = (requestId: string) =>
        decideRequest(dependencies, {
          requestId,
          deciderId,
          decision: "approved",
          comment: "",
        });
      const swap = submitRequest(dependencies, {
        applicantId,
        kind: "holidaySwap",
        targetDate: holiday,
        swapDate: workday,
        reason: "棚卸し",
        correctedPunch: undefined,
      });
      const early = ask(workday);
      decide(swap.id);

      expect(() => decide(early.id)).toThrow("差し戻して");
      decide(ask(holiday).id);
      withdrawRequest(dependencies, early.id, applicantId);
      expect(() => ask(workday)).toThrow("休日なので");
    },
  );

  it("L-11 L-16 AC-D41 年次有給休暇のある日は、後から振替で休みにできない。振替が承認待ちの間に年休が承認された時も、振替を承認できない", async () => {
    const { dependencies } = await setup(now);
    const swapTo = (swapDate: string) =>
      submitRequest(dependencies, {
        applicantId: "E004",
        kind: "holidaySwap",
        targetDate: "2026-12-19",
        swapDate,
        reason: "棚卸し",
        correctedPunch: undefined,
      });
    const leave = submit(dependencies, LeaveUnit.morning, "私用", "2026-12-22");
    expect(() => swapTo("2026-12-22")).toThrow(
      "2026-12-22には承認待ちの年次有給休暇があります。",
    );
    approve(dependencies, leave.id);
    expect(() => swapTo("2026-12-22")).toThrow(
      "2026-12-22には承認された年次有給休暇があります。",
    );

    const swap = swapTo("2026-12-23");
    const later = submit(dependencies, LeaveUnit.full, "私用", "2026-12-23");
    approve(dependencies, later.id);
    expect(() => approve(dependencies, swap.id)).toThrow(
      "差し戻して、休暇の無い出勤日で出し直してもらってください。",
    );
    const { requests, settings } = dependencies.repositories;
    requests.save({
      ...later,
      kind: "compensatoryLeave",
      leave: undefined,
      status: "approved",
    });
    expect(() => approve(dependencies, swap.id)).toThrow("承認された代休");
    // 会社が決めた休暇は、休日を含めて数える決まりの会社もあるので見ない
    const own = settings
      .get()
      .leaveTypes.find(
        ({ id }) => !["annual", "childCare", "familyCare"].includes(id),
      )!;
    requests.save({
      ...later,
      leave: { typeId: own.id, unit: LeaveUnit.full },
      status: "approved",
    });
    approve(dependencies, swap.id);
  });

  it("AC-E49 シフトの人は、その月の割り当てがまだ無ければ申請でき、割り当てができた後は、割り当ての無い日を断る", async () => {
    const { dependencies } = await setup(now);
    const { shiftAssignments } = dependencies.repositories;
    const ask = (targetDate: string) =>
      submitRequest(dependencies, {
        applicantId: "E009",
        kind: "leave",
        targetDate,
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: LeaveUnit.full },
      });
    const wish = ask("2027-02-10");
    expect(wish.status).toBe("pending");
    const patternId = shiftAssignments.listByEmployee("E009").at(0)!.patternId;
    shiftAssignments.save({
      id: "E009:2027-02-12",
      employeeId: "E009",
      date: "2027-02-12",
      patternId,
    });
    expect(() => ask("2027-02-11")).toThrow("休日なので");
    expect(ask("2027-02-12").status).toBe("pending");
    expect(() => approve(dependencies, wish.id)).toThrow("差し戻して");
  });

  it("AC-E48 先の申請を取り消すか、差し戻されれば、同じ日にまた申請できる", async () => {
    const { dependencies } = await setup(now);
    withdrawRequest(
      dependencies,
      submit(dependencies, LeaveUnit.full, "私用").id,
      "E004",
    );
    decideRequest(dependencies, {
      requestId: submit(dependencies, LeaveUnit.full, "私用").id,
      deciderId: "E003",
      decision: "returned",
      comment: "日を変えてください",
    });
    expect(submit(dependencies, LeaveUnit.full, "私用").status).toBe("pending");
  });

  it("L-11 L-12 AC-E48 前の版で、半休と全日が両方とも承認された日は、全日の1日と数える。承認待ちの重なりは、申請中の日数に2度入れない", async () => {
    const { dependencies } = await setup(now);
    const { requests } = dependencies.repositories;
    const before = summaryOf(dependencies);
    const half = submit(dependencies, LeaveUnit.morning, "私用");
    const full = {
      ...half,
      id: "full",
      leave: { typeId: "annual", unit: LeaveUnit.full },
    };
    requests.save(full);
    requests.save({ ...full, id: "full-again" });
    expect(summaryOf(dependencies).pendingDays).toBe(before.pendingDays + 1);

    requests.save({ ...half, status: "approved" });
    // 承認された半休と重なる全日は、もう承認できないので、申請中に入れない
    expect(summaryOf(dependencies).pendingDays).toBe(before.pendingDays);

    requests.save({ ...full, status: "approved" });
    expect(summaryOf(dependencies).balance.remaining).toBe(
      before.balance.remaining - 1,
    );
  });

  it("L-11 L-12 AC-E48 前の版で同じ日に2件出された年休は、2件目を承認できない。承認済みの2件は1日と数える", async () => {
    const { dependencies } = await setup(now);
    const before = summaryOf(dependencies);
    const first = submit(dependencies, LeaveUnit.full, "私用");
    const { requests } = dependencies.repositories;
    requests.save({ ...first, id: "second", reason: "通院" });
    // 承認待ちどうしは、互いに止め合わない
    approve(dependencies, first.id);
    expect(() => approve(dependencies, "second")).toThrow(
      "2026-12-21には、承認された年次有給休暇（全日）があります。",
    );
    requests.save({
      ...requests.list().find(({ id }) => id === first.id)!,
      id: "second",
    });
    const after = summaryOf(dependencies);
    expect(after.balance.remaining).toBe(before.balance.remaining - 1);
    expect(after.fiveDays.at(-1)!.takenDays).toBe(
      before.fiveDays.at(-1)!.takenDays + 1,
    );
  });
});
