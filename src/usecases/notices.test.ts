import { loadTestData } from "../demo/test-data";
import { approverIdsFor } from "../domain/approval";
import { CloseAction } from "../domain/monthly-close";
import type { Dependencies } from "./dependencies";
import { changeCloseStage, currentMonthOf } from "./monthly-close";
import { noticesFor } from "./notices";
import { overtimeReportOf } from "./overtime";
import { recordPunch } from "./punch";
import { saveClosingDay } from "./settings";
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

  it("L-41 AC-F17 締めていなくても、2週間を過ぎた11月15日からは出さない", async () => {
    const { dependencies } = await setup("2026-11-15T03:00:00Z");

    expect(healthOf(dependencies, "E003")).toEqual([]);
  });

  it("L-41 AC-F17 AC-G07 20日締めでは、10月分（9月21日から10月20日）の知らせを11月3日まで出す", async () => {
    const { dependencies, setNow } = await setup("2026-10-25T03:00:00Z");
    const e002 = find(dependencies, "E002");
    changeCloseStage(dependencies, e002, {
      action: CloseAction.reopen,
      employeeId: "E004",
      month: "2026-11",
      reason: "締め日を変えるため",
    });
    saveClosingDay(dependencies, e002, 20);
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

describe("L-52 F-08 18歳未満の人の知らせ", () => {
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

  it("L-52 AC-F21 18歳未満の人の時間外と深夜を、本人、承認者、人事、経営者に法令違反として知らせる", async () => {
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

  it("L-52 AC-F20 18歳になった日から後の労働は知らせない", async () => {
    const { dependencies } = await setup();
    setAdultDate(dependencies, "E004", "2026-12-21");
    lateNight(dependencies);

    expect(
      messagesAbout(dependencies, "E002", "E004").filter(
        (m) => m.includes("18歳未満") && m.includes("2026-12-2"),
      ),
    ).toEqual([]);
  });

  it("L-52 AC-F22 18歳未満の人の勤務形態がフレックスなら知らせる", async () => {
    const { dependencies } = await setup();
    setAdultDate(dependencies, "E005", "2027-06-01");

    expect(messagesAbout(dependencies, "E003", "E005")).toContainEqual(
      expect.stringContaining("勤務形態がフレックス"),
    );
  });
});
