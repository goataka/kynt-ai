import { loadTestData, testDataMonthEnd } from "../demo/test-data";
import { approverIdsFor } from "../domain/approval";
import { CloseAction } from "../domain/monthly-close";
import type { Employee } from "../domain/employee";
import { PunchKind, WorkLocation } from "../domain/punch";
import { RequestKind } from "../domain/request";
import type { Dependencies } from "./dependencies";
import { changeCloseStage, currentMonthOf } from "./monthly-close";
import { noticesFor, rankedNoticesFor } from "./notices";
import { overtimeReportOf } from "./overtime";
import { recordPunch } from "./punch";
import { submitRequest } from "./requests";
import { saveClosingDay } from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 要確認の日を残したまま承認や締めで進める時の理由（AC-G19） */
const passReason = "要確認の日は別に確かめた";

/** 試しのデータを読み込んだ状態。now は UTC */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  // 2027年より後の時点を試す時も、2026年12月の日付のまま読み込む。D-014
  await loadTestData(
    store,
    new Date(now < testDataMonthEnd ? now : testDataMonthEnd),
  );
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

    // 月36時間の予告と、年6回に達した予告（AC-F20）
    expect(messagesAbout(dependencies, "E003", "E011")).toHaveLength(2);
    expect(messagesAbout(dependencies, "E008", "E011")).toHaveLength(2);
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
    expect(messagesAbout(dependencies, "E008", "E011")).toHaveLength(2);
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

/** 移行した月の合計を入れる。法定外だけを決め、ほかは0 */
function saveOvertime(
  dependencies: Dependencies,
  employeeId: string,
  month: string,
  hours: number,
) {
  dependencies.repositories.monthlyRecords.save({
    id: `${employeeId}-${month}`,
    employeeId,
    month,
    legalOvertimeMinutes: hours * 60,
    legalHolidayMinutes: 0,
    workingMinutes: 0,
  });
}

describe("L-04 L-05 L-41 AC-F17 締めていない前の月の36協定の知らせ", () => {
  const overtimeOf = (dependencies: Dependencies, aboutId: string) =>
    messagesAbout(dependencies, "E002", aboutId).filter((m) =>
      m.includes("時間外"),
    );

  it("L-04 AC-F17 月が変わっても、締めていない前の月の予告を出し、締めたら出さない", async () => {
    const { dependencies, setNow } = await setup();
    setNow("2027-01-02T03:00:00Z");
    expect(overtimeOf(dependencies, "E011")).toEqual([
      expect.stringContaining("2026-12の時間外が36時間"),
    ]);

    const close = (actorId: string, action: CloseAction) =>
      changeCloseStage(dependencies, find(dependencies, actorId), {
        warningsAccepted: true,
        reason: passReason,
        action,
        employeeId: "E011",
        month: "2026-12",
      });
    close("E011", CloseAction.confirm);
    close("E008", CloseAction.approve);
    close("E002", CloseAction.close);
    expect(overtimeOf(dependencies, "E011")).toEqual([]);
  });

  it("L-04 AC-F17 同じ対象期間なら、年の累計の予告は今の月の分だけを出す", async () => {
    const { dependencies } = await setup("2027-01-02T03:00:00Z");
    saveOvertime(dependencies, "E010", "2026-04", 60);
    ["05", "06", "07", "08", "09", "10", "11", "12"].forEach((m) =>
      saveOvertime(dependencies, "E010", `2026-${m}`, 35),
    );

    const yearly = overtimeOf(dependencies, "E010").filter((m) =>
      m.includes("対象期間"),
    );
    expect(yearly).toEqual([expect.stringContaining("340時間")]);
  });

  it("L-04 AC-F17 起算日をまたいだ時は、前の対象期間の累計の予告も、どの月の分かを付けて出す", async () => {
    const { dependencies } = await setup("2027-04-02T03:00:00Z");
    saveOvertime(dependencies, "E010", "2026-04", 60);
    ["05", "06", "07", "08", "09", "10", "11", "12"].forEach((m) =>
      saveOvertime(dependencies, "E010", `2026-${m}`, 35),
    );

    expect(overtimeOf(dependencies, "E010")).toEqual([
      expect.stringContaining("2027-03分の対象期間の時間外が340時間"),
    ]);
  });
});

describe("L-41 AC-F17 前の期間の月80時間の知らせは、期間が終わってから2週間出す", () => {
  /** 管理監督者の E003 の10月は、週40時間を超えた時間が90時間。10月の期間は10月31日に終わる */
  const healthOf = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E003").filter((m) =>
      m.includes("2026-10の、週40時間を超えて働いた時間が90時間"),
    );

  it("L-41 AC-F17 締めても、期間が終わってから2週間の11月14日までは本人と人事に出し、11月15日からは出さない", async () => {
    const { dependencies, setNow } = await setup("2026-11-14T03:00:00Z");
    const close = (actorId: string, action: CloseAction) =>
      changeCloseStage(dependencies, find(dependencies, actorId), {
        warningsAccepted: true,
        reason: passReason,
        action,
        employeeId: "E003",
        month: "2026-10",
      });
    close("E003", CloseAction.confirm);
    close("E001", CloseAction.approve);
    close("E002", CloseAction.close);

    expect(healthOf(dependencies, "E003")).toHaveLength(1);
    expect(healthOf(dependencies, "E002")).toHaveLength(1);
    // 日本時間の11月14日23時59分
    setNow("2026-11-14T14:59:00Z");
    expect(healthOf(dependencies, "E003")).toHaveLength(1);
    // 日本時間の11月15日0時
    setNow("2026-11-14T15:00:00Z");
    expect(healthOf(dependencies, "E003")).toEqual([]);
    expect(healthOf(dependencies, "E002")).toEqual([]);
  });

  it("L-41 AC-F17 締めていない時も、締めた時と同じく、期間が終わってから14日の11月14日までは本人と人事に出し、上長には出さない", async () => {
    const { dependencies, setNow } = await setup("2026-11-14T14:59:00Z");

    expect(healthOf(dependencies, "E003")).toHaveLength(1);
    expect(healthOf(dependencies, "E002")).toHaveLength(1);
    expect(healthOf(dependencies, "E001")).toEqual([]);
    setNow("2026-11-14T15:00:00Z");
    expect(healthOf(dependencies, "E003")).toEqual([]);
  });

  it("L-41 AC-F17 締めていなくても、2週間を過ぎた11月15日からは出さない", async () => {
    const { dependencies } = await setup("2026-11-15T03:00:00Z");

    expect(healthOf(dependencies, "E003")).toEqual([]);
  });

  it("L-41 AC-F17 AC-G07 20日締めでは、10月分（9月21日から10月20日）の知らせを11月3日まで出す", async () => {
    // 10月25日に読み込むので、12月3日に締めた11月分はまだ無く、そのまま締め日を変えられる（D-008）
    const { dependencies, setNow } = await setup("2026-10-25T03:00:00Z");
    saveClosingDay(dependencies, find(dependencies, "E002"), 20);
    const anyHealth = () =>
      messagesAbout(dependencies, "E003", "E003").filter((m) =>
        m.includes("2026-10の、週40時間を超えて働いた時間"),
      );
    expect(anyHealth()).toHaveLength(1);

    setNow("2026-11-03T03:00:00Z");
    expect(anyHealth()).toHaveLength(1);
    setNow("2026-11-04T03:00:00Z");
    expect(anyHealth()).toEqual([]);
  });
});

describe("L-20 L-41 AC-G07 今の月は、締め日に合わせた期間で決める", () => {
  async function withClosingDay20(now: string) {
    const { dependencies, setNow } = await setup(now);
    const e002 = find(dependencies, "E002");
    changeCloseStage(dependencies, e002, {
      warningsAccepted: true,
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });
    saveClosingDay(dependencies, e002, 20);
    return { dependencies, setNow };
  }

  it("L-20 AC-G07 20日締めでは、12月20日までは12月分、12月21日からは1月分", async () => {
    const { dependencies, setNow } = await withClosingDay20(
      "2026-12-20T03:00:00Z",
    );
    expect(currentMonthOf(dependencies)).toBe("2026-12");
    // 日本時間の12月21日0時
    setNow("2026-12-20T15:00:00Z");
    expect(currentMonthOf(dependencies)).toBe("2027-01");
  });

  it("L-04 AC-G07 20日締めの12月25日は、1月分の36協定の予告を出す", async () => {
    const { dependencies } = await withClosingDay20("2026-12-25T03:00:00Z");
    saveOvertime(dependencies, "E010", "2027-01", 40);

    expect(
      messagesAbout(dependencies, "E010", "E010").filter((m) =>
        m.includes("時間外"),
      ),
    ).toEqual([expect.stringContaining("2027-01の時間外が40時間")]);
  });
});

describe("L-04 AC-F15 月末の法定外の見込みの知らせ", () => {
  /** E010 が12月1日から9日の出勤日（7日）に、9時から22時まで休憩1時間で働く。1日4時間の法定外 */
  async function longDays() {
    const { dependencies, setNow } = await setup("2026-12-01T00:00:00Z");
    const days = ["01", "02", "03", "04", "07", "08", "09"];
    const punches = [
      ["T00:00:00Z", "clockIn"],
      ["T03:00:00Z", "breakStart"],
      ["T04:00:00Z", "breakEnd"],
      ["T13:00:00Z", "clockOut"],
    ] as const;
    days.forEach((day) =>
      punches.forEach(([time, kind]) => {
        setNow(`2026-12-${day}${time}`);
        recordPunch(dependencies, {
          employeeId: "E010",
          kind,
          location: "office",
        });
      }),
    );
    setNow("2026-12-10T03:00:00Z");
    return dependencies;
  }

  it("L-04 AC-F15 法定外28時間で7日が過ぎると、月末の見込みが月45時間を超え、本人、承認者、人事に予告する", async () => {
    const dependencies = await longDays();
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E010"),
      "2026-12",
      "2026-12-10",
    );
    expect(report.status?.monthlyMinutes).toBe(28 * 60);
    expect(report.forecastMinutes).toBeGreaterThan(45 * 60);
    const forecast = (viewerId: string) =>
      messagesAbout(dependencies, viewerId, "E010").filter((m) =>
        m.includes("月末に"),
      );
    expect(forecast("E010")).toHaveLength(1);
    expect(forecast("E010")[0]).toContain("月45時間の上限を超えそうです。");
    expect(forecast("E001")).toHaveLength(1);
    expect(forecast("E002")).toHaveLength(1);
    expect(forecast("E003")).toEqual([]);
  });

  it("AC-F15 月が終わった月には見込みを出さない", async () => {
    const dependencies = await longDays();
    expect(
      overtimeReportOf(
        dependencies,
        find(dependencies, "E010"),
        "2026-11",
        "2026-12-10",
      ).forecastMinutes,
    ).toBeUndefined();
  });
});

describe("AC-K45 画面に出す知らせの並び", () => {
  it("AC-K45 L-04 L-12 L-41 上限超過を先に、次に法令で知らせるもの、最後に打刻漏れを並べる", async () => {
    const { dependencies } = await setup();
    const ranksFor = () =>
      rankedNoticesFor(dependencies, find(dependencies, "E002")).map((n) =>
        n.level === "violation" ? 0 : n.legal ? 1 : 2,
      );
    // 上限超過の無い時：36協定の予告（法令）が、打刻漏れより先
    const before = ranksFor();
    expect(before).toContain(1);
    expect(before).toContain(2);
    expect(before).toEqual([...before].sort((a, b) => a - b));

    // E011 に土曜の長い勤務（6時から23時）を足し、12月の時間外を月45時間の上限より多くする
    dependencies.repositories.punches.append({
      id: "long-in",
      employeeId: "E011",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-18T21:00:00.000Z",
    });
    dependencies.repositories.punches.append({
      id: "long-out",
      employeeId: "E011",
      kind: "clockOut",
      location: "office",
      punchedAt: "2026-12-19T14:00:00.000Z",
    });

    // 上限超過がある時：上限超過がいちばん先
    const after = ranksFor();
    expect(after[0]).toBe(0);
    expect(after).toContain(2);
    expect(after).toEqual([...after].sort((a, b) => a - b));
    const ranked = rankedNoticesFor(dependencies, find(dependencies, "E002"));
    // 画面の並びを変えても、知らせの中身は変わらない
    expect(ranked.map((n) => n.message).sort()).toEqual(
      noticesFor(dependencies, find(dependencies, "E002"))
        .map((n) => n.message)
        .sort(),
    );
  });
});

describe("L-56 AC-F21 副業・兼業の上限の知らせ", () => {
  const withSecondJob = (
    dependencies: Dependencies,
    order: "first" | "later",
    ownLimitHours: number,
    from = "2026-12-01",
  ) =>
    dependencies.repositories.employees.save({
      ...find(dependencies, "E004"),
      secondJob: {
        order,
        ownLimitHours,
        otherLimitHours: 80 - ownLimitHours,
        from,
      },
    });
  const secondJob = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E004").filter((m) =>
      m.includes("副業・兼業"),
    );

  it("L-56 AC-F21 自社が先の人は、法定外と休日労働が自社の上限を超えると、本人と上長と人事に知らせる", async () => {
    const { dependencies } = await setup();
    withSecondJob(dependencies, "first", 0);
    ["E004", "E003", "E002"].forEach((viewerId) => {
      expect(secondJob(dependencies, viewerId)).toEqual([
        expect.stringContaining("自社の上限0時間を超えました"),
      ]);
    });
    expect(secondJob(dependencies, "E005")).toEqual([]);
  });

  it("L-56 AC-F21 上限を超えていなければ知らせない", async () => {
    const { dependencies } = await setup();
    withSecondJob(dependencies, "first", 80);
    expect(secondJob(dependencies, "E004")).toEqual([]);
  });

  it("L-56 AC-F21 AC-H17 開始日が今月の期間より後なら、今月には当てはめず知らせない", async () => {
    const { dependencies } = await setup();
    withSecondJob(dependencies, "later", 0, "2027-01-01");
    expect(secondJob(dependencies, "E004")).toEqual([]);
  });

  it("L-56 AC-F21 AC-H17 開始日が今月の期間の途中でも、今月の全体に当てはめて知らせる", async () => {
    const { dependencies } = await setup();
    withSecondJob(dependencies, "later", 10, "2026-12-20");
    expect(secondJob(dependencies, "E004")).toEqual([
      expect.stringContaining("自社の上限10時間を超えました"),
    ]);
  });

  it("L-56 AC-F21 AC-C28 自社が後の人は、働いた時間のすべてを自社の上限と比べる", async () => {
    const { dependencies } = await setup();
    withSecondJob(dependencies, "later", 10);
    expect(secondJob(dependencies, "E004")).toEqual([
      expect.stringContaining("自社の上限10時間を超えました"),
    ]);
  });
});

describe("L-57 夜勤の回数と続く夜勤の知らせ", () => {
  /** E010 が、指定した日の21時から翌6時まで、休憩1時間で働く */
  async function nights(...days: string[]) {
    const { dependencies, setNow } = await setup("2026-12-01T00:00:00Z");
    const punches = [
      ["T12:00:00Z", "clockIn"],
      ["T16:00:00Z", "breakStart"],
      ["T17:00:00Z", "breakEnd"],
      ["T21:00:00Z", "clockOut"],
    ] as const;
    days.forEach((day) =>
      punches.forEach(([time, kind]) => {
        setNow(`2026-12-${day}${time}`);
        recordPunch(dependencies, {
          employeeId: "E010",
          kind,
          location: "office",
        });
      }),
    );
    setNow("2026-12-07T03:00:00Z");
    return dependencies;
  }
  const nightMessages = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E010").filter((m) =>
      m.includes("深夜"),
    );
  const approverOf = (dependencies: Dependencies) =>
    approverIdsFor(
      "E010",
      dependencies.repositories.employees.list(),
      "2026-12-07",
    )[0]!;

  it("L-57 AC-F23 深夜を含む勤務が月4日になると、健康診断の対象として本人と人事・労務に知らせる", async () => {
    const dependencies = await nights("01", "03", "04", "06");
    const expected =
      "加藤 恵（E010）：2026-12に深夜（22時から翌5時）を含む勤務が4日あります。深夜業に常時従事する人として、6か月以内ごとに1回の健康診断の対象です。";
    expect(nightMessages(dependencies, "E010")).toContain(expected);
    expect(nightMessages(dependencies, "E002")).toContain(expected);
    expect(nightMessages(dependencies, approverOf(dependencies))).toEqual([]);
  });

  it("L-57 AC-F23 深夜を含む勤務が月3日までなら、健康診断の知らせは出さない", async () => {
    const dependencies = await nights("01", "03", "05");
    expect(nightMessages(dependencies, "E002")).toEqual([]);
  });

  it("AC-F24 深夜を含む勤務が3日続くと、本人と上長と人事・労務に知らせる", async () => {
    const dependencies = await nights("01", "02", "03");
    const expected =
      "加藤 恵（E010）：2026-12-03まで、深夜を含む勤務が3日続いています。続く夜勤は2回までを目安に、休みや日勤を挟めるかを見直します。";
    expect(nightMessages(dependencies, "E010")).toEqual([expected]);
    expect(nightMessages(dependencies, "E002")).toEqual([expected]);
    expect(nightMessages(dependencies, approverOf(dependencies))).toEqual([
      expected,
    ]);
  });

  it("AC-F24 間に休みがあれば、続く夜勤の知らせは出さない", async () => {
    const dependencies = await nights("01", "02", "04");
    expect(nightMessages(dependencies, "E002")).toEqual([]);
  });
});

describe("L-54 F-08 18歳未満の人の知らせ", () => {
  const setAdultDate = (
    dependencies: Dependencies,
    id: string,
    adultDate: string,
  ) =>
    dependencies.repositories.employees.save({
      ...find(dependencies, id),
      adultDate,
    });
  const lateNight = (dependencies: Dependencies) => {
    // 2026-12-21 の9時から22時30分まで。法定外の時間外と深夜がある
    dependencies.repositories.punches.append({
      id: "minor-clockIn",
      employeeId: "E004",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-21T00:00:00.000Z",
    });
    dependencies.repositories.punches.append({
      id: "minor-clockOut",
      employeeId: "E004",
      kind: "clockOut",
      location: "office",
      punchedAt: "2026-12-21T13:30:00.000Z",
    });
  };

  it("L-54 AC-F26 18歳未満の人の時間外と深夜を、本人、承認者、人事、経営者に法令違反として知らせる", async () => {
    const { dependencies } = await setup();
    setAdultDate(dependencies, "E004", "2027-06-01");
    lateNight(dependencies);
    const minor = (viewerId: string) =>
      noticesFor(dependencies, find(dependencies, viewerId)).filter(
        (n) => n.employeeId === "E004" && n.message.includes("18歳未満"),
      );

    ["E004", "E003", "E002", "E001"].forEach((viewerId) => {
      expect(minor(viewerId)).toContainEqual({
        employeeId: "E004",
        level: "violation",
        message: expect.stringMatching(/2026-12-21に時間外、深夜の労働/),
      });
    });
    expect(minor("E005")).toEqual([]);
  });

  it("L-54 AC-F25 18歳になった日から後の労働は知らせない", async () => {
    const { dependencies } = await setup();
    setAdultDate(dependencies, "E004", "2026-12-21");
    lateNight(dependencies);

    expect(
      messagesAbout(dependencies, "E002", "E004").filter(
        (m) => m.includes("18歳未満") && m.includes("2026-12-2"),
      ),
    ).toEqual([]);
  });

  it("L-54 AC-F27 18歳未満の人の勤務形態がフレックスなら知らせる", async () => {
    const { dependencies } = await setup();
    setAdultDate(dependencies, "E005", "2027-06-01");

    expect(messagesAbout(dependencies, "E003", "E005")).toContainEqual(
      expect.stringContaining("勤務形態がフレックス"),
    );
  });
});

describe("36協定の有効期間の知らせ（F-12）", () => {
  const withValidity = (
    dependencies: Dependencies,
    validFrom: string | undefined,
    validTo: string | undefined,
  ) => {
    const settings = dependencies.repositories.settings.get();
    dependencies.repositories.settings.save({
      ...settings,
      overtimeAgreement: { ...settings.overtimeAgreement, validFrom, validTo },
    });
  };
  const employeeOf = (dependencies: Dependencies, id: string) =>
    dependencies.repositories.employees.list().find((e) => e.id === id)!;
  const agreementNotices = (dependencies: Dependencies, id: string) =>
    noticesFor(dependencies, employeeOf(dependencies, id)).filter(
      ({ employeeId }) => employeeId === "company",
    );

  it("AC-F29 有効期間が切れる30日前から、人事・労務、システム管理者、経営者に予告し、従業員には出さない", async () => {
    const { dependencies } = await setup("2026-12-25T03:00:00Z");
    withValidity(dependencies, "2026-04-01", "2027-01-20");

    const [notice] = agreementNotices(dependencies, "E002");
    expect(notice).toMatchObject({ level: "warning" });
    expect(notice?.message).toContain("2027-01-20で切れます（あと26日）");
    expect(agreementNotices(dependencies, "E001")).toHaveLength(1);
    expect(agreementNotices(dependencies, "E004")).toEqual([]);
  });

  it("AC-F29 有効期間が切れた後は、上限超過と同じ重さで知らせる。31日より前には出さない", async () => {
    const { dependencies } = await setup("2026-12-25T03:00:00Z");
    withValidity(dependencies, "2025-12-01", "2026-11-30");
    const [expired] = agreementNotices(dependencies, "E002");
    expect(expired).toMatchObject({ level: "violation" });
    expect(expired?.message).toContain("2026-11-30で切れています");

    withValidity(dependencies, "2026-04-01", "2027-03-31");
    expect(agreementNotices(dependencies, "E002")).toEqual([]);
  });

  it("AC-F42 D-068 有効期間が入っていない協定は、入れるよう人事・労務、システム管理者、経営者に予告し、従業員には出さない", async () => {
    const { dependencies } = await setup("2026-12-25T03:00:00Z");
    withValidity(dependencies, undefined, undefined);
    const [missing] = agreementNotices(dependencies, "E002");
    expect(missing).toMatchObject({ level: "warning" });
    expect(missing?.message).toContain("36協定の有効期間が入っていません");
    expect(agreementNotices(dependencies, "E001")).toHaveLength(1);
    expect(agreementNotices(dependencies, "E004")).toEqual([]);
  });
});

describe("L-60 AC-F36 短時間の人の社会保険の適用の見込み", () => {
  const insuranceMessages = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E011").filter((m) =>
      m.includes("社会保険"),
    );

  it("L-60 AC-F36 社会保険に入っていない印の人の、前の2か月の実労働が週20時間以上なら、本人と人事・労務に知らせ、上長には出さない", async () => {
    const { dependencies } = await setup();
    const employee = find(dependencies, "E011");
    dependencies.repositories.employees.save({
      ...employee,
      shortTimeUninsured: true,
    });
    const [message] = insuranceMessages(dependencies, "E011");
    expect(message).toMatch(
      /^.+（E011）：実際の労働時間が2か月続けて週20時間以上です（2026-10は週.+、2026-11は週.+）。この状態が続くか、続く見込みの時は、3か月目の初日から社会保険の加入の対象です。/,
    );
    expect(insuranceMessages(dependencies, "E002")).toEqual([message]);
    expect(
      insuranceMessages(dependencies, employee.managerId ?? "E003"),
    ).toEqual([]);
  });

  it("L-60 AC-F36 印の無い人には、社会保険の見込みを知らせない", async () => {
    const { dependencies } = await setup();
    expect(insuranceMessages(dependencies, "E002")).toEqual([]);
  });
});

describe("L-62 AC-E39 有期の契約の満了と無期への転換", () => {
  const contractMessages = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E011").filter((m) =>
      m.includes("有期の契約"),
    );
  const withContract = async (
    fixedTermContract: Employee["fixedTermContract"],
  ) => {
    const { dependencies } = await setup();
    const employee = find(dependencies, "E011");
    dependencies.repositories.employees.save({
      ...employee,
      fixedTermContract,
    });
    return { dependencies, managerId: employee.managerId ?? "E003" };
  };

  it("L-62 AC-E39 3回以上更新した人の満了の60日前からは、人事・労務だけに雇い止めの予告の期限を知らせる", async () => {
    const { dependencies, managerId } = await withContract({
      since: "2023-02-01",
      until: "2027-01-31",
      renewals: 3,
    });
    const [message] = contractMessages(dependencies, "E002");
    expect(message).toMatch(
      /^.+（E011）：有期の契約が2027-01-31に満了します。更新しない時は、2027-01-01までに本人に予告します。/,
    );
    expect(contractMessages(dependencies, "E011")).toEqual([]);
    expect(contractMessages(dependencies, managerId)).toEqual([]);
  });

  it("L-62 AC-E39 通算5年を超える人には、本人と人事・労務に無期への転換を申し込めることを知らせる", async () => {
    const { dependencies } = await withContract({
      since: "2021-04-01",
      until: "2027-01-31",
      renewals: 5,
      noRenewalStated: true,
    });
    const messages = contractMessages(dependencies, "E011");
    expect(messages).toEqual([
      expect.stringMatching(
        /有期の契約を通算した期間が5年を超えます。2027-01-31までに申し込むと、次の日から期間の定めのない契約に変わります/,
      ),
    ]);
    expect(contractMessages(dependencies, "E002")).toEqual(messages);
  });

  it("L-62 AC-E39 満了の60日より前と、予告の要らない契約には知らせない", async () => {
    const later = await withContract({
      since: "2023-04-01",
      until: "2027-03-31",
      renewals: 3,
    });
    expect(contractMessages(later.dependencies, "E002")).toEqual([]);
    const short = await withContract({
      since: "2026-08-01",
      until: "2027-01-31",
      renewals: 1,
    });
    expect(contractMessages(short.dependencies, "E002")).toEqual([]);
  });
});

describe("L-32 AC-D27 代わりに出した打刻修正の、本人への知らせ（D-13）", () => {
  const correctionMessages = (dependencies: Dependencies, viewerId: string) =>
    messagesAbout(dependencies, viewerId, "E009").filter((m) =>
      m.includes("代わりに申請"),
    );
  const correction = (proxyId: string | undefined) => ({
    applicantId: "E009",
    kind: RequestKind.punchCorrection,
    targetDate: "2026-12-10",
    reason: "退勤の押し忘れ",
    correctedPunch: {
      kind: PunchKind.clockOut,
      location: WorkLocation.office,
      punchedAt: "2026-12-10T09:00:00Z",
      replacesPunchId: undefined,
    },
    proxyId,
  });

  it("L-32 AC-D27 上長が代わりに出した打刻修正を、本人と人事・労務に知らせ、上長には出さない", async () => {
    const { dependencies } = await setup();
    submitRequest(dependencies, correction("E008"));
    const [message] = correctionMessages(dependencies, "E009");
    expect(message).toMatch(
      /（E009）：.+さんが、2026-12-10の打刻修正（退勤 18:00）を代わりに申請し、承認待ちです。/,
    );
    expect(correctionMessages(dependencies, "E002")).toEqual([message]);
    expect(correctionMessages(dependencies, "E008")).toEqual([]);
  });

  it("AC-D27 本人が出した打刻修正は知らせない", async () => {
    const { dependencies } = await setup();
    submitRequest(dependencies, correction(undefined));
    expect(correctionMessages(dependencies, "E009")).toEqual([]);
  });
});

describe("人数が多い時の知らせ D-101", () => {
  it("同じ人の打刻を勤務の日に分けるのは、1回の知らせの中で1回だけにする。次に読む時は、変わった後の打刻で数える", async () => {
    const { dependencies } = await setup();
    const listed = new Map<string, number>();
    const { punches } = dependencies.repositories;
    const counting: Dependencies = {
      ...dependencies,
      repositories: {
        ...dependencies.repositories,
        punches: {
          ...punches,
          listByEmployee: (id) => {
            listed.set(id, (listed.get(id) ?? 0) + 1);
            return punches.listByEmployee(id);
          },
        },
      },
    };
    const hr = find(dependencies, "E002");
    const before = noticesFor(counting, hr);
    // 直す前は、1人について20回を超えていた
    expect(listed.size).toBeGreaterThan(10);
    expect(Math.max(...listed.values())).toBe(1);

    // 覚えた物を次に持ち越さない
    recordPunch(
      { ...dependencies, now: () => new Date("2026-12-23T23:00:00Z") },
      {
        employeeId: "E004",
        kind: PunchKind.clockIn,
        location: WorkLocation.office,
      },
    );
    expect(noticesFor(counting, hr)).not.toEqual(before);
  });
});
