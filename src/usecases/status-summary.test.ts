import { loadTestData } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import type { Dependencies } from "./dependencies";
import {
  canSeeStatusSummary,
  statusSummaryOf,
  statusTargetsOf,
  todayStatusOf,
} from "./status-summary";
import { recordPunch } from "./punch";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。now は UTC */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;
const idsOf = (people: readonly { employeeId: string }[]) =>
  people.map((p) => p.employeeId);
const targetIds = (dependencies: Dependencies, viewerId: string) =>
  statusTargetsOf(dependencies, find(dependencies, viewerId), "2026-12").map(
    (e) => e.id,
  );

describe("L-04 L-12 L-32 AC-M01 人事と経営者は全員の状況を見る", () => {
  it("AC-M05 AC-M07 打刻が1件も無く記録なしの日だけがある人を記録なしに数え、シフトの割り当ての無い日は数えない（D-025）", async () => {
    const { dependencies } = await setup();
    const people = idsOf(
      statusSummaryOf(
        dependencies,
        find(dependencies, "E002"),
        "2026-12",
      ).items.find((i) => i.kind === "unrecorded")!.people,
    );

    expect(people).toContain("E001");
    expect(people).not.toContain("E034");
  });

  it("AC-M05 週の所定労働日数が会社の勤務日より少ない人（週3日のパートなど）は、打刻の無い平日を記録なしに数えない（D-025）", async () => {
    const { dependencies } = await setup();
    const { workStyles, employees } = dependencies.repositories;
    const e001 = find(dependencies, "E001");
    const style = workStyles.list().find(({ id }) => id === e001.workStyleId)!;
    workStyles.save({ ...style, id: "part-3days", weeklyWorkDays: 3 });
    employees.save({
      ...e001,
      workStyleId: "part-3days",
      workStyleChanges: undefined,
    });
    const people = idsOf(
      statusSummaryOf(
        dependencies,
        find(dependencies, "E002"),
        "2026-12",
      ).items.find((i) => i.kind === "unrecorded")!.people,
    );

    expect(people).not.toContain("E001");
  });

  it("L-32 AC-M01 AC-M07 承認待ち、打刻漏れ、記録なし、36協定の予告の件数と、当てはまる人が出る", async () => {
    const { dependencies } = await setup();
    const summary = statusSummaryOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    );
    const item = (kind: string) => summary.items.find((i) => i.kind === kind)!;

    expect(item("pendingRequests").count).toBe(8);
    expect(idsOf(item("pendingRequests").people)).toEqual([
      "E004",
      "E022",
      "E023",
      "E025",
      "E027",
      "E028",
      "E030",
      "E039",
    ]);
    // 退勤の打刻漏れ（E004、E030）と、出勤日に打刻も休暇も無い日（記録なし）は分けて数える。D-025、AC-M07
    expect(idsOf(item("missingClockOut").people)).toEqual(["E004", "E030"]);
    // 試しのデータの最初の10人は、受け入れ基準の場面の日だけに打刻があり、ほかの出勤日は記録なしになる
    expect(idsOf(item("unrecorded").people)).toEqual([
      "E001",
      "E002",
      "E003",
      "E004",
      "E005",
      "E006",
      "E007",
      "E008",
      "E009",
      "E010",
    ]);
    expect(idsOf(item("overtimeWarning").people)).toEqual(["E011"]);
    expect(item("overtimeExceeded").count).toBe(0);
  });

  it("AC-M01 人事・労務と経営者は全員が対象になる", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E002")).toHaveLength(31);
    expect(targetIds(dependencies, "E001")).toHaveLength(31);
  });

  it("AC-M01 締めの段階ごとに、その月の人を分ける", async () => {
    const { dependencies } = await setup();
    const { stages } = statusSummaryOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-11",
    );
    const stage = (key: string) =>
      idsOf(stages.find((s) => s.stage === key)!.people);
    expect(stage("confirmed")).toEqual(["E005"]);
    expect(stage("closed")).toEqual(["E004"]);
    expect(stage("open")).toHaveLength(29);
  });

  it("AC-M01 その月の締めの期間に在籍していない人は出さない", async () => {
    const { dependencies } = await setup();
    const e007: Employee = {
      ...find(dependencies, "E007"),
      retireDate: "2026-11-30",
    };
    dependencies.repositories.employees.save(e007);
    expect(targetIds(dependencies, "E002")).not.toContain("E007");
    expect(
      statusTargetsOf(dependencies, find(dependencies, "E002"), "2026-11").map(
        (e) => e.id,
      ),
    ).toContain("E007");
  });
});

describe("J-02 AC-M02 上長は自分が承認する部下の分だけ見る", () => {
  it("J-02 AC-M02 E008 には部下の E009 と E011 だけが出る", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E008")).toEqual(["E009", "E011"]);
    const { items } = statusSummaryOf(
      dependencies,
      find(dependencies, "E008"),
      "2026-12",
    );
    expect(items.find((i) => i.kind === "pendingRequests")!.count).toBe(0);
  });

  it("J-02 AC-M02 代理承認者の E003 には、自分の部下と、代わりに承認する E009 と E011 が出て、自分は出ない", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E003")).toEqual([
      "E004",
      "E005",
      "E006",
      "E007",
      "E009",
      "E011",
      "E038",
      "E039",
      "E040",
    ]);
  });

  it("J-02 AC-M02 承認する部下がいない従業員と監査は開けない", async () => {
    const { dependencies } = await setup();
    const employees = dependencies.repositories.employees.list();
    const can = (id: string) =>
      canSeeStatusSummary(find(dependencies, id), employees, "2026-12-25");
    expect(can("E004")).toBe(false);
    expect(can("E010")).toBe(false);
    expect(can("E003")).toBe(true);
    expect(can("E002")).toBe(true);
    expect(can("E001")).toBe(true);
  });
});

describe("AC-M03 所属ごとの時間", () => {
  it("AC-M03 店舗の2人の実労働と法定外の合計と、1人あたりが出る", async () => {
    const { dependencies } = await setup();
    const { departments } = statusSummaryOf(
      dependencies,
      find(dependencies, "E008"),
      "2026-12",
    );
    expect(departments).toEqual([
      {
        department: "店舗",
        people: 2,
        workingMinutes: 13470,
        legalOvertimeMinutes: 2670,
        averageWorkingMinutes: 6735,
        averageLegalOvertimeMinutes: 1335,
      },
    ]);
  });
});

describe("AC-M06 勤務先ごとの時間", () => {
  it("AC-M06 出勤の打刻に場所の名前を入れた日を、その勤務先の人数、出勤日数、実労働に数える", async () => {
    const now = "2026-12-25T03:00:00Z";
    const { dependencies, store, setNow } = createTestDependencies(now);
    await loadTestData(store, new Date(now));
    const punch = (kind: "clockIn" | "clockOut", at: string) => {
      setNow(at);
      recordPunch(dependencies, {
        employeeId: "E011",
        kind,
        location: "office",
        place: "渋谷店",
      });
    };
    punch("clockIn", "2026-12-26T00:00:00Z");
    punch("clockOut", "2026-12-26T09:00:00Z");
    const { places } = statusSummaryOf(
      dependencies,
      find(dependencies, "E008"),
      "2026-12",
    );
    expect(places.find((p) => p.place === "渋谷店")).toEqual({
      place: "渋谷店",
      people: 1,
      days: 1,
      actualMinutes: 540,
    });
    expect(places.at(-1)?.place).toBe("場所の名前なし");
  });
});

describe("L-41 AC-F07 AC-M01 月80時間超は、状況の一覧でも人事・労務にだけ出す", () => {
  /** E011（上長は E008）の10月に、週40時間を超えた時間が約90時間になる合計を入れる。31日の枠は177時間8分 */
  async function withLongMonth() {
    const { dependencies } = await setup();
    dependencies.repositories.monthlyRecords.save({
      id: "E011-2026-10",
      employeeId: "E011",
      month: "2026-10",
      legalOvertimeMinutes: 80 * 60,
      legalHolidayMinutes: 0,
      workingMinutes: (177 + 90) * 60,
    });
    return dependencies;
  }
  const healthItem = (dependencies: Dependencies, viewerId: string) =>
    statusSummaryOf(
      dependencies,
      find(dependencies, viewerId),
      "2026-10",
    ).items.find((i) => i.kind === "healthOver80");

  it("L-41 AC-F07 AC-M01 人事・労務には、月80時間超の件数と当てはまる人が出る", async () => {
    const dependencies = await withLongMonth();
    const item = healthItem(dependencies, "E002");
    // 試しのデータの E003（管理監督者）も、10月は90時間を超える
    expect(item?.count).toBe(2);
    expect(idsOf(item?.people ?? [])).toEqual(["E003", "E011"]);
  });

  it("L-41 AC-F07 AC-M02 上長、代理承認者、経営者とシステム管理者には、月80時間超の項目そのものを出さない", async () => {
    const dependencies = await withLongMonth();
    // E008 は E011 の上長、E003 は代理承認者、E001 は経営者とシステム管理者
    expect(targetIds(dependencies, "E008")).toContain("E011");
    for (const viewerId of ["E008", "E003", "E001"]) {
      expect(healthItem(dependencies, viewerId)).toBeUndefined();
    }
    // ほかの項目は今までどおり出る
    expect(
      statusSummaryOf(
        dependencies,
        find(dependencies, "E008"),
        "2026-10",
      ).items.map((i) => i.kind),
    ).toEqual([
      "pendingRequests",
      "pendingCloses",
      "missingClockOut",
      "unrecorded",
      "overtimeWarning",
      "overtimeExceeded",
      "fiveDaysShort",
    ]);
  });
});

describe("今日の出勤の状況（M-02）", () => {
  const todayIds = (dependencies: Dependencies, viewerId: string) =>
    todayStatusOf(dependencies, find(dependencies, viewerId)).flatMap((g) =>
      idsOf(g.people),
    );

  it("AC-M04 J-02 上長は部下だけを見て、人事は全員を見る", async () => {
    const { dependencies } = await setup();

    expect(todayIds(dependencies, "E008").toSorted()).toEqual(
      targetIds(dependencies, "E008").toSorted(),
    );
    expect(todayIds(dependencies, "E008")).not.toContain("E004");
    expect(todayIds(dependencies, "E002")).toContain("E004");
  });

  it("AC-M04 1人は1つの状況にだけ入り、6つの状況を順に出す", async () => {
    const { dependencies } = await setup();
    const groups = todayStatusOf(dependencies, find(dependencies, "E002"));
    const ids = groups.flatMap((g) => idsOf(g.people));

    expect(groups.map((g) => g.label)).toEqual([
      "勤務中",
      "休憩中",
      "退勤",
      "未出勤",
      "休暇",
      "休日",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("AC-M04 打刻した人は勤務中に、休日でも未出勤に入れない", async () => {
    const { dependencies } = await setup("2026-12-27T03:00:00Z");
    // 2026-12-27 は日曜で、法定休日
    dependencies.repositories.punches.append({
      id: "AC-M04-in",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-27T01:00:00Z",
    });
    const groups = todayStatusOf(dependencies, find(dependencies, "E002"));
    const of = (label: string) =>
      idsOf(groups.find((g) => g.label === label)!.people);

    expect(of("勤務中")).toContain("E010");
    expect(of("未出勤")).toEqual([]);
    expect(of("休日")).toContain("E004");
  });

  it("AC-M04 変形労働時間制の人は、割り当ての無い日を未出勤に入れず休日に出す。勤務表の記録なしと同じ（D-025）", async () => {
    // 2026-12-25（金）の始業の前。E036 は1か月単位の変形で、この日に割り当てがある
    const { dependencies } = await setup("2026-12-24T23:00:00Z");
    const stateOf = (id: string) =>
      todayStatusOf(dependencies, find(dependencies, "E002")).find((g) =>
        idsOf(g.people).includes(id),
      )!.label;

    expect(stateOf("E036")).toBe("未出勤");
    dependencies.repositories.shiftAssignments.remove("E036:2026-12-25");
    expect(stateOf("E036")).toBe("休日");
  });

  it("AC-M04 AC-E24 育児休業や休職などの期間の人は、未出勤に入れず休暇に出す", async () => {
    const { dependencies } = await setup("2026-12-24T23:00:00Z");
    const stateOf = (id: string) =>
      todayStatusOf(dependencies, find(dependencies, "E002")).find((g) =>
        idsOf(g.people).includes(id),
      )!.label;
    expect(stateOf("E010")).toBe("未出勤");

    dependencies.repositories.employees.save({
      ...find(dependencies, "E010"),
      absencePeriods: [{ kind: "childcare", from: "2026-12-01" }],
    });
    expect(stateOf("E010")).toBe("休暇");
  });

  /** 2026-12-25（金）の日本時間 */
  const on = (time: string) =>
    new Date(`2026-12-25T${time}:00+09:00`).toISOString();
  const personOf = (dependencies: Dependencies, id: string) =>
    todayStatusOf(dependencies, find(dependencies, "E002"))
      .flatMap((g) => g.people.map((p) => ({ ...p, label: g.label })))
      .find((p) => p.employeeId === id)!;
  const punchAt = (
    dependencies: Dependencies,
    employeeId: string,
    kind: "clockIn" | "clockOut",
    punchedAt: string,
  ) =>
    dependencies.repositories.punches.append({
      id: `${employeeId}-${punchedAt}`,
      employeeId,
      kind,
      location: "office",
      punchedAt,
    });

  it("AC-M09 始業を過ぎても打刻の無い人に印を付け、未出勤の初めに出す。始業の時刻ちょうどでは付けない", async () => {
    const before = await setup(on("09:00"));
    expect(personOf(before.dependencies, "E010")).toMatchObject({
      label: "未出勤",
      plan: "09:00から",
      isLate: false,
    });

    const { dependencies } = await setup(on("09:01"));
    expect(personOf(dependencies, "E010").isLate).toBe(true);
    // シフトと変形は、その日の割り当ての始業で見る（E035 は早番の7:00、E034 は遅番の13:00、E036 は9:00）
    expect(personOf(dependencies, "E035")).toMatchObject({
      plan: "07:00から",
      isLate: true,
    });
    expect(personOf(dependencies, "E034")).toMatchObject({
      plan: "13:00から",
      isLate: false,
    });
    expect(personOf(dependencies, "E036")).toMatchObject({
      plan: "09:00から",
      isLate: true,
    });
    const flags = todayStatusOf(dependencies, find(dependencies, "E002"))
      .find((g) => g.label === "未出勤")!
      .people.map((p) => p.isLate);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));

    punchAt(dependencies, "E010", "clockIn", on("09:01"));
    expect(personOf(dependencies, "E010").isLate).toBe(false);
  });

  it("AC-M09 出勤の時刻を自分で決める人（フレックス、裁量労働、管理監督者）には、始業を過ぎた印を付けない", async () => {
    const { dependencies } = await setup(on("15:00"));
    expect(personOf(dependencies, "E005")).toMatchObject({
      label: "未出勤",
      plan: "コアタイム 11:00から",
      isLate: false,
    });
    for (const id of ["E006", "E003"])
      expect(personOf(dependencies, id), id).toMatchObject({
        label: "未出勤",
        plan: "",
        isLate: false,
      });
  });

  it("AC-M09 AC-D21 承認された代休の人は、未出勤に入れず休暇に出し、始業を過ぎた印を付けない。承認を待つ間は付ける", async () => {
    const { dependencies } = await setup(on("11:00"));
    const { requests } = dependencies.repositories;
    const request = {
      ...requests.list()[0]!,
      id: "AC-M09-compensatory",
      applicantId: "E010",
      kind: "compensatoryLeave" as const,
      targetDate: "2026-12-25",
      leave: undefined,
    };
    requests.save({ ...request, status: "pending" });
    expect(personOf(dependencies, "E010")).toMatchObject({
      label: "未出勤",
      isLate: true,
    });
    requests.save({ ...request, status: "approved" });
    expect(personOf(dependencies, "E010")).toMatchObject({
      label: "休暇",
      plan: "代休",
      isLate: false,
    });
  });

  it("AC-M09 休暇は単位だけを出し、健康や家族の事情が分かる種類の名前は出さない", async () => {
    const { dependencies } = await setup(on("10:00"));
    const base = dependencies.repositories.requests
      .list()
      .find((r) => r.kind === "leave" && r.status === "approved")!;
    dependencies.repositories.requests.save({
      ...base,
      id: "AC-M09-leave",
      applicantId: "E010",
      targetDate: "2026-12-25",
      leave: { typeId: "childNursing", unit: "full" },
    });
    const person = personOf(dependencies, "E010");
    expect(person.label).toBe("休暇");
    expect(JSON.stringify(person)).not.toMatch(/看護|childNursing/);
  });

  it("AC-M09 出勤と退勤の時刻は今日の勤務のものを出し、0時をまたいで続く勤務は始まった時刻を出す。前の日で終わった勤務は出さない", async () => {
    const { dependencies } = await setup(on("18:30"));
    punchAt(dependencies, "E010", "clockIn", on("08:50"));
    punchAt(dependencies, "E010", "clockOut", on("12:00"));
    punchAt(dependencies, "E010", "clockIn", on("13:00"));
    punchAt(dependencies, "E010", "clockOut", on("18:05"));
    expect(personOf(dependencies, "E010")).toMatchObject({
      label: "退勤",
      clockIn: on("08:50"),
      clockOut: on("18:05"),
    });

    const night = await setup(on("03:00"));
    const start = "2026-12-24T13:00:00.000Z";
    // E034 の試しのデータの12月24日の打刻と混ざらないよう、打刻の無い人で試す
    night.dependencies.repositories.employees.save({
      ...find(night.dependencies, "E034"),
      id: "N1",
    });
    punchAt(night.dependencies, "N1", "clockIn", start);
    expect(personOf(night.dependencies, "N1")).toMatchObject({
      label: "勤務中",
      clockIn: start,
      clockOut: undefined,
    });
    punchAt(night.dependencies, "N1", "clockOut", on("02:00"));
    // 割り当ての無い人なので休日に入る。前の日の時刻は出さない
    expect(personOf(night.dependencies, "N1")).toMatchObject({
      label: "休日",
      clockIn: undefined,
      clockOut: undefined,
    });
  });
});
