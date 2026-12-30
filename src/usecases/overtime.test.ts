import { loadTestData } from "../demo/test-data";
import { defaultOvertimeAgreement } from "../domain/overtime-agreement";
import { OvertimeAlertKind } from "../domain/overtime-agreement";
import type { Dependencies } from "./dependencies";
import { noticesFor } from "./notices";
import { monthlyOvertimeOf, overtimeReportOf } from "./overtime";
import { saveOvertimeAgreement, SettingsRuleError } from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータの12月25日（日本時間）。loadedAt は試しのデータを読み込んだ時で、日付はその月に合わせてずれる */
async function setup(now = "2026-12-25T03:00:00Z", loadedAt = now) {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(loadedAt));
  return dependencies;
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;
const kindsOf = (dependencies: Dependencies, id: string, month: string) =>
  overtimeReportOf(
    dependencies,
    find(dependencies, id),
    month,
  ).status?.alerts.map((a) => a.kind);

/** 2027年1月の平日20日に、その人の出勤、休憩、退勤の打刻を足す */
function addJanuaryWorkdays(
  dependencies: Dependencies,
  employeeId: string,
  clockOut: string,
) {
  const workdays = [
    ...["04", "05", "06", "07", "08", "11", "12", "13", "14", "15"],
    ...["18", "19", "20", "21", "22", "25", "26", "27", "28", "29"],
  ];
  const instant = (date: string, time: string) =>
    new Date(`2027-01-${date}T${time}:00+09:00`).toISOString();
  workdays.forEach((date) =>
    (
      [
        ["clockIn", "09:00"],
        ["breakStart", "12:00"],
        ["breakEnd", "13:00"],
        ["clockOut", clockOut],
      ] as const
    ).forEach(([kind, time]) =>
      dependencies.repositories.punches.append({
        id: `${employeeId}-${date}-${kind}`,
        employeeId,
        kind,
        location: "office",
        punchedAt: instant(date, time),
      }),
    ),
  );
}

describe("L-04、L-05 試しのデータの36協定", () => {
  it("移行した月の合計を、打刻からの計算より先に使う", async () => {
    const dependencies = await setup();
    expect(
      monthlyOvertimeOf(dependencies, find(dependencies, "E011"), "2026-04"),
    ).toMatchObject({ legalOvertimeMinutes: 50 * 60 });
  });

  it("AC-F01、AC-F12、AC-F20 E011 の12月は月36時間と年6回に達した予告だけ。年396時間でも上限超過にしない", async () => {
    const dependencies = await setup();
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E011"),
      "2026-12",
    );
    expect(report.status?.yearlyMinutes).toBe(396 * 60);
    expect(report.status?.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.monthlyNear,
      OvertimeAlertKind.specialMonthsNear,
    ]);
  });

  it("AC-F03 E011 の9月は年300時間で、年360時間の予告", async () => {
    const dependencies = await setup();
    expect(kindsOf(dependencies, "E011", "2026-09")).toContain(
      OvertimeAlertKind.yearlyNear,
    );
  });

  it("AC-F04 E004 の3月は、法定外と法定休日の合計90時間で、月100時間未満の予告", async () => {
    const dependencies = await setup();
    expect(kindsOf(dependencies, "E004", "2026-03")).toContain(
      OvertimeAlertKind.withHolidayNear,
    );
  });

  it("AC-F05、AC-F11 E004 の4月は、起算月をまたいだ3月との平均82時間30分で上限超過", async () => {
    const dependencies = await setup();
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E004"),
      "2026-04",
    );
    expect(report.status?.maxAverageMinutes).toBe(82 * 60 + 30);
    expect(report.status?.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.averageOver,
    );
  });

  it("L-41 AC-F07、AC-F13 管理監督者 E003 の10月は、36協定の対象外で、週40時間を超えた時間が90時間", async () => {
    const dependencies = await setup();
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E003"),
      "2026-10",
    );
    expect(report.status).toBeUndefined();
    expect(report.healthExcessMinutes).toBe(90 * 60);
  });
});

describe("L-04、L-41 知らせる相手", () => {
  const about = (dependencies: Dependencies, viewerId: string, id: string) =>
    noticesFor(dependencies, find(dependencies, viewerId))
      .filter((n) => n.employeeId === id)
      .map((n) => n.level);

  it("AC-F01 予告は本人、上長、人事に出し、経営者とほかの人には出さない", async () => {
    const dependencies = await setup();
    // 月36時間の予告と、年6回に達した予告（AC-F20）
    expect(about(dependencies, "E011", "E011")).toEqual(["warning", "warning"]);
    expect(about(dependencies, "E008", "E011")).toEqual(["warning", "warning"]);
    expect(about(dependencies, "E002", "E011")).toEqual(["warning", "warning"]);
    expect(about(dependencies, "E001", "E011")).toEqual([]);
    expect(about(dependencies, "E004", "E011")).toEqual([]);
  });

  it("L-04 AC-F02 上限超過は経営者にも出す", async () => {
    const dependencies = await setup("2026-03-31T03:00:00Z");
    expect(about(dependencies, "E001", "E004")).toContain("violation");
    expect(about(dependencies, "E003", "E004")).toContain("violation");
  });

  it("L-41 AC-F07 月80時間を超えた時間は、本人と人事に出し、上長には出さない。E004 の3月は90時間で、上長は manager の権限を持つ E003", async () => {
    const dependencies = await setup("2026-03-31T03:00:00Z");
    const health = (viewerId: string) =>
      noticesFor(dependencies, find(dependencies, viewerId)).filter(
        (n) =>
          n.employeeId === "E004" && n.message.includes("週40時間を超えて"),
      );
    expect(find(dependencies, "E003").roles).toContain("manager");
    expect(find(dependencies, "E004").managerId).toBe("E003");
    // 上長の E003 には、36協定の予告は出るが、月80時間の知らせは出ない
    expect(
      noticesFor(dependencies, find(dependencies, "E003")).some(
        (n) => n.employeeId === "E004",
      ),
    ).toBe(true);
    expect(health("E004")).toHaveLength(1);
    expect(health("E004")[0]?.message).toContain("90時間");
    expect(health("E002")).toHaveLength(1);
    expect(health("E003")).toHaveLength(0);
  });

  it("L-41 AC-F07 20日締めなら、E004 の3月分（2月21日から3月20日の28日）の枠は160時間で、超えた時間は107時間8分", async () => {
    const dependencies = await setup();
    const { settings } = dependencies.repositories;
    // 締めた月があると締め日は画面から変えられないので、設定を直に置く
    settings.save({ ...settings.get(), closingDay: 20 });
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E004"),
      "2026-03",
    );
    // 移行した月の合計の労働時間は267時間8分。暦月の31日の枠だと90時間になる
    expect(report.healthExcessMinutes).toBe(267 * 60 + 8 - 160 * 60);
  });
});

describe("L-41 労働時間の状況の把握", () => {
  it("L-41 AC-F18 裁量労働の E006 は、みなし時間ではなく実際に働いた時間で、週40時間を超えた時間を数える", async () => {
    const dependencies = await setup("2027-02-01T03:00:00Z");
    // 実際は1日13時間で20日の260時間。労働時間は、みなし9時間の19日と、祝日（成人の日）の1月11日の実際の13時間で184時間
    addJanuaryWorkdays(dependencies, "E006", "23:00");
    const report = overtimeReportOf(
      dependencies,
      find(dependencies, "E006"),
      "2027-01",
    );

    // 31日の月の枠は177時間8分。労働時間で数えると6時間52分になり、80時間を超えたことを知らせ損なう
    expect(
      monthlyOvertimeOf(dependencies, find(dependencies, "E006"), "2027-01"),
    ).toMatchObject({ workingMinutes: 184 * 60, actualMinutes: 260 * 60 });
    expect(report.healthExcessMinutes).toBe(260 * 60 - (177 * 60 + 8));
  });
});

describe("L-04 36協定の登録", () => {
  it("L-04 AC-F14 フレックスの E005 は、清算期間の総枠を超えた時間で月45時間を数える", async () => {
    // E005 は、読み込んだ月の前の月に打刻がある。1月に重ならないよう、12月に読み込んだまま2月になった形にする
    const dependencies = await setup(
      "2027-02-01T03:00:00Z",
      "2026-12-25T03:00:00Z",
    );
    addJanuaryWorkdays(dependencies, "E005", "21:00");

    // 31日の月の総枠は177時間8分。実労働220時間との差の42時間52分が法定外
    expect(
      monthlyOvertimeOf(dependencies, find(dependencies, "E005"), "2027-01"),
    ).toMatchObject({ legalOvertimeMinutes: 220 * 60 - (177 * 60 + 8) });
    expect(kindsOf(dependencies, "E005", "2027-01")).toEqual([
      OvertimeAlertKind.monthlyNear,
    ]);
  });

  it("人事は登録でき、監査ログに残る", async () => {
    const dependencies = await setup();
    const changed = { ...defaultOvertimeAgreement, startMonth: 1 };
    saveOvertimeAgreement(dependencies, find(dependencies, "E002"), changed);
    expect(dependencies.repositories.settings.get().overtimeAgreement).toEqual(
      changed,
    );
    expect(dependencies.repositories.auditLogs.list().at(-1)?.action).toBe(
      "overtimeAgreementChanged",
    );
  });

  it("従業員は登録できず、法令の上限を超える値も登録できない", async () => {
    const dependencies = await setup();
    expect(() =>
      saveOvertimeAgreement(
        dependencies,
        find(dependencies, "E004"),
        defaultOvertimeAgreement,
      ),
    ).toThrow(SettingsRuleError);
    expect(() =>
      saveOvertimeAgreement(dependencies, find(dependencies, "E002"), {
        ...defaultOvertimeAgreement,
        monthlyLimitMinutes: 46 * 60,
      }),
    ).toThrow("月の上限は45時間までです。");
  });
});

describe("副業や兼業の相手の会社の時間の申告（C-11）", () => {
  it("AC-C37 L-56 E011 の12月に相手の会社の申告70時間を入れると、休日労働を含む月100時間未満の上限超過になり、月の時間は自社だけで数える", async () => {
    const dependencies = await setup();
    const employee = {
      ...find(dependencies, "E011"),
      otherEmployerHours: [{ month: "2026-12", minutes: 70 * 60 }],
    };
    const report = overtimeReportOf(dependencies, employee, "2026-12");
    expect(report.status?.monthlyMinutes).toBe(36 * 60);
    expect(report.status?.alerts.map((a) => a.kind)).toContain(
      OvertimeAlertKind.withHolidayOver,
    );
  });
});
