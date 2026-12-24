import { approverIdsFor } from "../domain/approval";
import { employeeOn, type Employee } from "../domain/employee";
import { testEmployees, testWorkStyles } from "../demo/test-data";
import { login } from "./auth";
import { parseCsv } from "./csv";
import {
  canManageEmployees,
  EmployeeRuleError,
  importEmployees,
  parseEmployeeCsv,
  saveEmployee,
  toEmployeeCsv,
  workStyleChangeFieldOf,
} from "./employees";
import { fieldsOf } from "./input-field";
import { createTestDependencies } from "./test-dependencies";

function setup() {
  const { dependencies, setNow } = createTestDependencies(
    "2026-12-14T00:00:00Z",
  );
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  testWorkStyles.forEach((w) => dependencies.repositories.workStyles.save(w));
  return { dependencies, setNow };
}

const byId = (id: string) => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

const newcomer: Employee = {
  id: "E012",
  name: "試験 新人",
  department: "開発",
  managerId: "E003",
  delegateId: undefined,
  roles: ["employee"],
  hireDate: "2027-01-04",
  workStyleId: "W01",
};

describe("従業員の管理", () => {
  it("AC-H04 H-01 人事・労務とシステム管理者だけが管理できる", () => {
    expect(canManageEmployees(byId("E002"))).toBe(true);
    expect(canManageEmployees(byId("E001"))).toBe(true);
    expect(canManageEmployees(byId("E003"))).toBe(false);
    expect(() =>
      saveEmployee(setup().dependencies, byId("E004"), newcomer),
    ).toThrow(EmployeeRuleError);
  });

  it("AC-H01 H-01 I-01 登録すると監査ログに変更前と変更後が残る", () => {
    const { dependencies } = setup();

    saveEmployee(dependencies, byId("E002"), newcomer);
    saveEmployee(dependencies, byId("E002"), {
      ...newcomer,
      retireDate: "2027-03-31",
    });

    const logs = dependencies.repositories.auditLogs.list();
    expect(logs.map(({ action }) => action)).toEqual([
      "employee.create",
      "employee.update",
    ]);
    expect(logs[1]?.before).toContain("退職 なし");
    expect(logs[1]?.after).toContain("退職 2027-03-31");
  });

  it("AC-I01 I-01 自分の権限を変えた時は、監査ログに変える前の権限を残す", () => {
    const { dependencies } = setup();
    const hr = byId("E002");

    // 人事・労務の E002 が、自分の人事・労務の権限を外す
    saveEmployee(dependencies, hr, { ...hr, roles: ["employee"] });

    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.actorId).toBe("E002");
    expect(log?.actorRoles).toEqual(["employee", "hr"]);
    expect(log?.after).not.toContain("人事・労務");
  });

  it("AC-I01 H-02 I-01 CSVで自分の権限を変えても、どの行の監査ログにも変える前の権限を残す", () => {
    const { dependencies } = setup();
    const admin = byId("E001");
    // E001 の行が先にあり、E001 に人事・労務を足す。後の行の監査ログにも、足す前の権限を残す
    const csv = toEmployeeCsv([
      { ...admin, roles: [...admin.roles, "hr"] },
      newcomer,
    ]);

    importEmployees(dependencies, admin, csv);

    const logs = dependencies.repositories.auditLogs.list();
    expect(logs).toHaveLength(2);
    logs.forEach((log) =>
      expect(log.actorRoles).toEqual(["employee", "admin", "executive"]),
    );
  });

  it.each([
    ["番号の形", { id: "E 012" }, "番号"],
    ["氏名が空", { name: " " }, "氏名"],
    ["権限が無い", { roles: [] }, "権限"],
    ["入社日の形", { hireDate: "2027/01/04" }, "入社日"],
    ["退職日が入社日より前", { retireDate: "2026-12-31" }, "退職日"],
    ["勤務形態が無い", { workStyleId: "W99" }, "勤務形態"],
    ["18歳になる日の形", { adultDate: "2027/06/01" }, "18歳になる日"],
    ["上長がいない", { managerId: "E999" }, "上長"],
    ["代理承認者がいない", { delegateId: "E999" }, "代理承認者"],
  ])("AC-H01 H-01 %s時は登録しない", (_, change, word) => {
    const { dependencies } = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), { ...newcomer, ...change }),
    ).toThrow(word);
    expect(
      dependencies.repositories.employees.list().some((e) => e.id === "E012"),
    ).toBe(false);
  });

  it("AC-H02 H-01 上長をたどって本人に戻る時は登録しない", () => {
    const { dependencies } = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E003"),
        managerId: "E004",
      }),
    ).toThrow("本人に戻ります");
  });

  it("AC-H16 L-56 C-09 副業・兼業の上限は、自社と相手の会社の合計が80時間以内なら登録できる", () => {
    const { dependencies } = setup();
    const save = (ownLimitHours: number, otherLimitHours: number) =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        secondJob: {
          order: "later",
          ownLimitHours,
          otherLimitHours,
          from: "2026-12-01",
        },
      });

    expect(() => save(45, 36)).toThrow("合計を80時間以内");
    expect(() => save(-1, 10)).toThrow("合計を80時間以内");
    save(45, 35);
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.secondJob,
    ).toEqual({
      order: "later",
      ownLimitHours: 45,
      otherLimitHours: 35,
      from: "2026-12-01",
    });
  });

  it("AC-D28 代理承認者の期間は、保存すると監査ログに残り、CSVで代理承認者を変えずに取り込むと今のまま残り、変えると外れる", () => {
    const { dependencies } = setup();
    const period = { from: "2026-12-24", until: "2027-01-05" };
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E008"),
      delegatePeriod: period,
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.after).toContain("代理 E003（2026-12-24から2027-01-05）");

    const e008 = () =>
      dependencies.repositories.employees.list().find((e) => e.id === "E008")!;
    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(e008().delegatePeriod).toEqual(period);

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(
        dependencies.repositories.employees
          .list()
          .map((e) => (e.id === "E008" ? { ...e, delegateId: "E002" } : e)),
      ),
    );
    expect(e008().delegateId).toBe("E002");
    expect(e008().delegatePeriod).toBeUndefined();
  });

  it.each([
    [{ from: "2027-01-05", until: "2026-12-24" }, "E003", "始まりの日"],
    [{ from: "" }, "E003", "始まりの日を年-月-日"],
    [{ from: "2026-12-24" }, undefined, "代理承認者も選んで"],
  ])(
    "AC-D28 代理承認者の期間 %o（代理 %s）は保存しない",
    (period, delegateId, message) => {
      const { dependencies } = setup();
      expect(() =>
        saveEmployee(dependencies, byId("E002"), {
          ...byId("E008"),
          delegateId,
          delegatePeriod: period,
        }),
      ).toThrow(message);
    },
  );

  it("AC-H18 L-52 F-09 運転の業務の印は、保存すると監査ログに残り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    saveEmployee(dependencies, byId("E002"), { ...byId("E004"), driver: true });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("運転の業務 なし");
    expect(log?.after).toContain("運転の業務 あり");

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.driver,
    ).toBe(true);
  });

  it("AC-F34 L-53 災害の復旧と復興の業務の期間は、保存すると監査ログに残り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      disasterRecoveryPeriods: [{ from: "2026-12-01", until: "2027-03-31" }],
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("災害の復旧と復興の業務 なし");
    expect(log?.after).toContain(
      "災害の復旧と復興の業務 2026-12-01から2027-03-31",
    );

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.disasterRecoveryPeriods,
    ).toEqual([{ from: "2026-12-01", until: "2027-03-31" }]);
  });

  it("AC-F36 L-60 社会保険に入っていない短時間の人の印は、保存すると監査ログに残り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      shortTimeUninsured: true,
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("社会保険に入っていない短時間の人 いいえ");
    expect(log?.after).toContain("社会保険に入っていない短時間の人 はい");

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.shortTimeUninsured,
    ).toBe(true);
  });

  it("AC-E39 L-62 有期の契約は、保存すると監査ログに残り、正しくない入力は断り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        fixedTermContract: {
          since: "2026-04-01",
          until: "2026-03-31",
          renewals: 0,
        },
      }),
    ).toThrow("満了日は");
    const fixedTermContract = {
      since: "2024-04-01",
      until: "2027-03-31",
      renewals: 2,
    };
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      fixedTermContract,
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("有期の契約 なし");
    expect(log?.after).toContain(
      "有期の契約 2024-04-01から通算、2027-03-31に満了、更新2回",
    );
    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.fixedTermContract,
    ).toEqual(fixedTermContract);
  });

  it("AC-C37 L-56 ほかの会社の時間の申告は、保存すると監査ログに残り、正しくない申告は断り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        otherEmployerHours: [{ month: "2026-12", minutes: -60 }],
      }),
    ).toThrow("0以上");
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      otherEmployerHours: [{ month: "2026-12", minutes: 90 }],
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("ほかの会社の時間の申告 なし");
    expect(log?.after).toContain("ほかの会社の時間の申告 2026-12は1.5時間");

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(
      dependencies.repositories.employees.list().find((e) => e.id === "E004")
        ?.otherEmployerHours,
    ).toEqual([{ month: "2026-12", minutes: 90 }]);
  });

  it("AC-H19 L-03 F-11 人ごとの休日の曜日は監査ログに残り、法定休日と所定休日の重なりと、締めた月がある人の変更は断り、CSVで取り込んでも今のまま残る", () => {
    const { dependencies } = setup();
    const own = {
      legalHolidayWeekday: 3,
      scheduledHolidayWeekdays: [0],
    } as const;
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      holidayWeekdays: own,
    });
    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.before).toContain("休日の曜日 会社と同じ");
    expect(log?.after).toContain("休日の曜日 法定休日 水、所定休日 日");

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        holidayWeekdays: {
          legalHolidayWeekday: 0,
          scheduledHolidayWeekdays: [0],
        },
      }),
    ).toThrow("日曜は所定休日の曜日なので、法定休日の曜日にできません。");

    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    const saved = () =>
      dependencies.repositories.employees
        .list()
        .find((e) => e.id === "E004") as Employee;
    expect(saved().holidayWeekdays).toEqual(own);

    dependencies.repositories.monthlyCloses.save({
      id: "E004-2026-11",
      employeeId: "E004",
      month: "2026-11",
      stage: "closed",
      updatedAt: "2026-12-01T00:00:00.000Z",
      updatedBy: "E002",
    });
    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...saved(),
        holidayWeekdays: undefined,
      }),
    ).toThrow(
      "締めた月（2026-11分）があるので、この人の休日の曜日は変えられません。",
    );
    saveEmployee(dependencies, byId("E002"), {
      ...saved(),
      name: "名前だけ変える",
    });
    expect(saved().name).toBe("名前だけ変える");
  });

  it("AC-H17 L-56 C-09 副業・兼業の変更で締めた月の法定外の計算が変わる時は断り、締めていない月からなら変えられる", () => {
    const { dependencies } = setup();
    const close = (month: string) =>
      dependencies.repositories.monthlyCloses.save({
        id: `E004-${month}`,
        employeeId: "E004",
        month,
        stage: "closed",
        updatedAt: "2026-12-01T00:00:00.000Z",
        updatedBy: "E002",
      });
    const save = (secondJob: Employee["secondJob"]) =>
      saveEmployee(dependencies, byId("E002"), {
        ...(dependencies.repositories.employees
          .list()
          .find((e) => e.id === "E004") as Employee),
        secondJob,
      });
    const job = {
      order: "later",
      ownLimitHours: 40,
      otherLimitHours: 40,
      from: "2026-12-01",
    } as const;
    close("2026-11");

    expect(() => save({ ...job, from: "2026-11-01" })).toThrow(
      "締めた月（2026-11分）",
    );
    save(job);
    // 上限は知らせにだけ使うため、締めた月があっても変えられる
    save({ ...job, ownLimitHours: 30, otherLimitHours: 50 });
    // 自社が先は計算を変えないため、締めた月を含めてもよい
    save({ ...job, order: "first", from: "2026-11-01" });
    save(job);
    close("2026-12");
    expect(() => save(undefined)).toThrow("締めた月（2026-12分）");
    // 期間の途中で始まる月も、月の全体に当てはめる。12月の計算は変わらない
    save({ ...job, from: "2026-12-10" });
    expect(() => save({ ...job, from: "2027-01-01" })).toThrow(
      "締めた月（2026-12分）",
    );
    save({ ...job, until: "2026-12-31" });
    expect(() =>
      save({ ...job, from: "2026-12-01", until: "2026-11-30" }),
    ).toThrow("開始日以後");
  });

  it("AC-H05 人事・労務はシステム管理者の権限を付けられない", () => {
    const { dependencies } = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...newcomer,
        roles: ["employee", "admin"],
      }),
    ).toThrow("システム管理者だけ");
  });

  it("AC-H05 最後のシステム管理者の権限は外せない", () => {
    const { dependencies } = setup();
    const admin = byId("E001");

    expect(() =>
      saveEmployee(dependencies, admin, {
        ...admin,
        roles: admin.roles.filter((role) => role !== "admin"),
      }),
    ).toThrow("1人もいなくなる");
  });

  it("AC-H03 H-01 退職日を過ぎた人はログインできない", async () => {
    const { dependencies, setNow } = setup();
    const { createCredential } = await import("./auth");
    dependencies.repositories.credentials.save(
      await createCredential("E012", "password-1", "2026-12-14T00:00:00Z"),
    );
    saveEmployee(dependencies, byId("E002"), {
      ...newcomer,
      hireDate: "2026-12-01",
      retireDate: "2026-12-15",
    });

    setNow("2026-12-15T14:00:00Z");
    await expect(
      login(dependencies, "E012", "password-1"),
    ).resolves.toBeTruthy();
    setNow("2026-12-15T15:00:00Z");
    await expect(login(dependencies, "E012", "password-1")).rejects.toThrow();
  });
});

describe("従業員のCSV", () => {
  it("AC-H06 H-02 書き出したCSVを読むと同じ従業員になる", () => {
    const csv = toEmployeeCsv(testEmployees);

    expect(parseEmployeeCsv(csv)).toEqual(
      // CSVに無い項目は、読み込みの時に今の値を残す（importEmployees）。試しのデータで入れている項目を外して比べる
      testEmployees.map((e) => ({
        ...e,
        childCareCount: undefined,
        delegatePeriod: undefined,
        absencePeriods: undefined,
        workStyleChanges: undefined,
        fixedTermContract: undefined,
        transfer: undefined,
        hourlyWage: undefined,
        familyCareCount: undefined,
        shortTimeUninsured: undefined,
        driver: undefined,
        driverVehicle: undefined,
        adultDate: undefined,
        otherEmployerHours: undefined,
        secondJob: undefined,
        holidayWeekdays: undefined,
      })),
    );
  });

  it("AC-H07 H-02 CSVで登録と変更をまとめて行う。同じファイルの中の上長も使える", () => {
    const { dependencies } = setup();
    const csv = [
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日",
      "E013,試験 部長,営業,,,従業員;上長,W01,2027-01-04,",
      "E014,試験 営業,営業,E013,,従業員,W01,2027-01-04,",
      "E004,田中 翔太,開発,E003,,従業員,W01,2024-04-01,2027-03-31",
    ].join("\r\n");

    expect(importEmployees(dependencies, byId("E002"), csv)).toEqual({
      created: 2,
      updated: 1,
    });
    const list = dependencies.repositories.employees.list();
    expect(list.find((e) => e.id === "E014")?.managerId).toBe("E013");
    expect(list.find((e) => e.id === "E013")?.roles).toEqual([
      "employee",
      "manager",
    ]);
    expect(list.find((e) => e.id === "E004")?.retireDate).toBe("2027-03-31");
  });

  it("AC-H20 F-08 CSVで読み込み直しても、CSVに無い18歳になる日は消さない", () => {
    const { dependencies } = setup();
    const e004 = byId("E004");
    dependencies.repositories.employees.save({
      ...e004,
      adultDate: "2027-05-01",
    });
    const csv = [
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日",
      "E004,試験 三郎,開発,E003,,従業員,W01,2024-04-01,",
    ].join("\r\n");

    importEmployees(dependencies, byId("E002"), csv);

    const list = dependencies.repositories.employees.list();
    expect(list.find((e) => e.id === "E004")?.adultDate).toBe("2027-05-01");
  });

  it("AC-H08 H-02 1行でも問題があれば1人も登録しない", () => {
    const { dependencies } = setup();
    const before = dependencies.repositories.employees.list().length;
    const csv = [
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日",
      "E013,試験 部長,営業,,,従業員,W01,2027-01-04,",
      "E014,,営業,E013,,従業員,W01,2027-01-04,",
    ].join("\n");

    expect(() => importEmployees(dependencies, byId("E002"), csv)).toThrow(
      "E014：氏名",
    );
    expect(dependencies.repositories.employees.list()).toHaveLength(before);
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });

  it.each([
    ["見出しが違う", "番号,氏名\nE013,試験", "1行目"],
    [
      "権限の名前が違う",
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日\nE013,試験,営業,,,社長,W01,2027-01-04,",
      "社長",
    ],
    [
      "同じ番号が2回",
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日\nE013,試験,営業,,,従業員,W01,2027-01-04,\nE013,試験,営業,,,従業員,W01,2027-01-04,",
      "2回",
    ],
  ])("AC-H08 H-02 %s時は読み込まない", (_, csv, word) => {
    expect(() =>
      importEmployees(setup().dependencies, byId("E002"), csv),
    ).toThrow(word);
  });
});

describe("従業員のCSVの監査ログ（受け入れ基準の補強）", () => {
  it("AC-H07 H-02 I-01 CSVで登録と変更をまとめて行うと、監査ログが1人ずつ残る", () => {
    const { dependencies } = setup();
    const csv = [
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日",
      "E013,試験 部長,営業,,,従業員;上長,W01,2027-01-04,",
      "E014,試験 営業,営業,E013,,従業員,W01,2027-01-04,",
      "E004,田中 翔太,開発,E003,,従業員,W01,2024-04-01,2027-03-31",
    ].join("\r\n");

    importEmployees(dependencies, byId("E002"), csv);

    const logs = dependencies.repositories.auditLogs
      .list()
      .map(({ action, actorId, targetId }) => [action, actorId, targetId]);
    expect(logs).toHaveLength(3);
    expect(logs).toEqual(
      expect.arrayContaining([
        ["employee.create", "E002", "E013"],
        ["employee.create", "E002", "E014"],
        ["employee.update", "E002", "E004"],
      ]),
    );
  });
});

describe("CSVを読む", () => {
  it("AC-H09 BOM、引用符、引用符の中のカンマと改行を扱う", () => {
    expect(parseCsv('﻿a,"b,c","d""e"\r\n"f\ng",h\n\n')).toEqual([
      ["a", "b,c", 'd"e'],
      ["f\ng", "h"],
    ]);
  });
});

describe("従業員のCSVの書き出しと読み込み（受け入れ確認2の補強）", () => {
  it.each(["E002", "E001"])(
    "AC-H06 H-02 %s が全員を書き出し、そのまま読み込むと同じ従業員になる。退職日と勤務形態の変更の履歴も変わらない",
    (actorId) => {
      const { dependencies } = setup();
      dependencies.repositories.employees.save({
        ...byId("E004"),
        retireDate: "2027-03-31",
        workStyleChanges: [{ from: "2027-01-01", workStyleId: "W03" }],
      });
      const before = dependencies.repositories.employees.list();

      importEmployees(dependencies, byId(actorId), toEmployeeCsv(before));

      expect(dependencies.repositories.employees.list()).toEqual(before);
    },
  );
});

describe("誤りのある欄（使いやすさの見直し2）", () => {
  const failureOf = (run: () => void) => {
    try {
      run();
    } catch (error) {
      return { message: (error as Error).message, fields: fieldsOf(error) };
    }
    throw new Error("誤りになりませんでした");
  };

  it("AC-K11 複数の欄の問題は、文を今のまま1行ずつにし、関わる欄を全て付ける", () => {
    expect(
      failureOf(() =>
        saveEmployee(setup().dependencies, byId("E002"), {
          ...newcomer,
          name: "",
          retireDate: "2027-01-01",
        }),
      ),
    ).toEqual({
      message:
        "E012：氏名を入れてください。\nE012：退職日は入社日より後にしてください。",
      fields: ["name", "hireDate", "retireDate"],
    });
  });

  it("AC-K11 勤務形態の変更の問題は、その適用日の変更に付ける", () => {
    expect(
      failureOf(() =>
        saveEmployee(setup().dependencies, byId("E002"), {
          ...newcomer,
          workStyleChanges: [{ from: "2027-02-15", workStyleId: "W02" }],
        }),
      ).fields,
    ).toEqual([workStyleChangeFieldOf("2027-02-15")]);
  });

  it("AC-K11 システム管理者が1人もいなくなる時は、変えた欄（権限か退職日）に付ける", () => {
    const { dependencies } = setup();
    const admin = byId("E001");
    const message =
      "退職日の無いシステム管理者が1人もいなくなるので、変えられません。";

    expect(
      failureOf(() =>
        saveEmployee(dependencies, admin, {
          ...admin,
          roles: admin.roles.filter((role) => role !== "admin"),
        }),
      ),
    ).toEqual({ message, fields: ["roles"] });
    expect(
      failureOf(() =>
        saveEmployee(dependencies, admin, {
          ...admin,
          retireDate: "2027-03-31",
        }),
      ),
    ).toEqual({ message, fields: ["retireDate"] });
  });
});

describe("前もって入れる異動 要件 H-06", () => {
  const transfer = {
    effectiveDate: "2026-12-20",
    department: "開発",
    managerId: "E003",
  };
  const find = (dependencies: ReturnType<typeof setup>["dependencies"]) =>
    dependencies.repositories.employees.list().find((e) => e.id === "E009")!;

  it("AC-H21 異動を保存すると監査ログに残り、適用日の前は今の上長が、適用日からは新しい上長が承認する", () => {
    const { dependencies } = setup();
    saveEmployee(dependencies, byId("E002"), { ...byId("E009"), transfer });

    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.after).toContain("異動 2026-12-20から 開発 上長 E003");
    const employees = dependencies.repositories.employees.list();
    expect(approverIdsFor("E009", employees, "2026-12-19")).toEqual([
      "E008",
      "E003",
    ]);
    expect(approverIdsFor("E009", employees, "2026-12-20")).toEqual(["E003"]);
    expect(employeeOn(find(dependencies), "2026-12-20").department).toBe(
      "開発",
    );
    expect(employeeOn(find(dependencies), "2026-12-19").department).toBe(
      "店舗",
    );
  });

  it("AC-H21 CSVで取り込んでも異動は今のまま残り、適用日を過ぎて保存すると今の所属と上長に移る", () => {
    const { dependencies, setNow } = setup();
    saveEmployee(dependencies, byId("E002"), { ...byId("E009"), transfer });
    importEmployees(
      dependencies,
      byId("E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(find(dependencies).transfer).toEqual(transfer);

    setNow("2026-12-21T00:00:00Z");
    saveEmployee(dependencies, byId("E002"), find(dependencies));
    expect(find(dependencies)).toMatchObject({
      department: "開発",
      managerId: "E003",
      transfer: undefined,
    });
  });

  it.each([
    [{ ...transfer, effectiveDate: "" }, "異動の適用日を入れて"],
    [{ ...transfer, department: " " }, "異動の後の所属を入れて"],
    [
      { ...transfer, effectiveDate: "2026-12-01", department: "" },
      "異動の後の所属を入れて",
    ],
    [{ ...transfer, managerId: "E999" }, "E999 の人がいません"],
    [{ ...transfer, managerId: "E009" }, "E009 の人がいません"],
  ])("AC-H21 異動 %o は保存しない", (bad, message) => {
    const { dependencies } = setup();
    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E009"),
        transfer: bad,
      }),
    ).toThrow(message);
  });

  it("AC-H21 異動の後の上長をたどって本人に戻る時は保存しない", () => {
    const { dependencies } = setup();
    // E008 を、適用日から E009 の部下にする
    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E008"),
        transfer: { ...transfer, managerId: "E009" },
      }),
    ).toThrow("本人に戻ります");
  });
});
