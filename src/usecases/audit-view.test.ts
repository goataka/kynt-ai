import { loadTestData } from "../demo/test-data";
import { CloseAction } from "../domain/monthly-close";
import type { AuditLog } from "../domain/audit-log";
import {
  auditRowOf,
  AuditViewRuleError,
  searchAuditLogs,
  toAuditCsv,
  verifyAuditLogs,
} from "./audit-view";
import type { Dependencies } from "./dependencies";
import { changeCloseStage } from "./monthly-close";
import { recordPunch } from "./punch";
import { decideRequest, submitRequest } from "./requests";
import { saveClosingDay, saveOvertimeAgreement } from "./settings";
import { createTestDependencies } from "./test-dependencies";

async function setup(now = "2026-12-24T23:30:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}

async function setupWithStore(now = "2026-12-24T23:30:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, store };
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** 打刻、修正の申請、承認、締め、設定の変更を1つずつする */
function operate(dependencies: Dependencies) {
  recordPunch(dependencies, {
    employeeId: "E004",
    kind: "clockIn",
    location: "office",
  });
  const request = submitRequest(dependencies, {
    applicantId: "E004",
    kind: "punchCorrection",
    targetDate: "2026-12-23",
    reason: "退勤の押し忘れ",
    correctedPunch: {
      kind: "clockOut",
      location: "office",
      punchedAt: "2026-12-23T09:00:00Z",
      replacesPunchId: undefined,
    },
  });
  decideRequest(dependencies, {
    requestId: request.id,
    deciderId: "E003",
    decision: "approved",
    comment: "確認した",
  });
  changeCloseStage(dependencies, find(dependencies, "E002"), {
    warningsAccepted: true,
    action: CloseAction.reopen,
    employeeId: "E004",
    month: "2026-11",
    reason: "直し漏れ",
  });
  saveClosingDay(dependencies, find(dependencies, "E002"), 20);
}

describe("監査ログ 要件 I-01 から I-03", () => {
  it("AC-I04 打刻、申請、承認、締め、36協定の登録のログの中身は日本語で、内部の英語の値を出さない", async () => {
    const { dependencies } = await setup();
    operate(dependencies);
    saveOvertimeAgreement(dependencies, find(dependencies, "E002"), {
      startMonth: 4,
      monthlyLimitMinutes: 45 * 60,
      yearlyLimitMinutes: 360 * 60,
      specialClause: undefined,
    });
    const texts = dependencies.repositories.auditLogs
      .list()
      .slice(-6)
      .flatMap((log) => [log.detail, log.before ?? "", log.after ?? ""]);

    expect(texts.filter((text) => /[A-Za-z]{2,}/.test(text))).toEqual([]);
    expect(texts.join("\n")).toMatch(
      /起算月4月、月45時間、年360時間、特別条項なし/,
    );
  });

  it("AC-F33 予告の割合を変えると、36協定の変更の前と後に予告の割合が出る", async () => {
    const { dependencies } = await setup();
    const agreement = {
      startMonth: 4,
      monthlyLimitMinutes: 45 * 60,
      yearlyLimitMinutes: 360 * 60,
      specialClause: undefined,
    };
    saveOvertimeAgreement(dependencies, find(dependencies, "E002"), agreement);
    saveOvertimeAgreement(dependencies, find(dependencies, "E002"), {
      ...agreement,
      warningPercent: 70,
    });
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect(log.before).toContain("予告80%");
    expect(log.after).toContain("予告70%");
  });

  it("AC-I04 対象の欄に、申請と打刻の番号（UUID）や英語の値を出さず、読める名前を出す（不具合 D-034）", async () => {
    const { dependencies } = await setup();
    operate(dependencies);
    const { employees, requests, auditLogs } = dependencies.repositories;
    const targets = auditLogs
      .list()
      .slice(-6)
      .map(
        (log) => auditRowOf(log, employees.list(), requests.list()).targetId,
      );

    expect(
      targets.filter((target) => /[0-9a-f]{8}-|^[a-z]+$/.test(target)),
    ).toEqual([]);
    expect(targets).toEqual(expect.arrayContaining(["打刻", "会社の設定"]));
    expect(targets.some((target) => /^申請（E004 /.test(target))).toBe(true);
  });

  it("AC-I01 日時、操作した人、権限、操作、対象、変更前、変更後、理由が残る", async () => {
    const { dependencies } = await setup();
    operate(dependencies);
    const logs = dependencies.repositories.auditLogs.list();

    expect(logs.map((log) => log.action)).toEqual([
      "punch",
      "request.submit",
      "request.approved",
      "monthlyClose.reopen",
      // 締め日を変えると、確定した月が未確定に戻る（D-057）
      "monthlyClose.changedAfterConfirm",
      "closingDayChanged",
    ]);
    logs.forEach((log) => {
      expect(log.occurredAt).toBe("2026-12-24T23:30:00.000Z");
      expect(log.actorRoles?.length).toBeGreaterThan(0);
      expect(log.after).toBeTruthy();
    });
    expect(logs[1]).toMatchObject({
      actorId: "E004",
      actorRoles: ["employee"],
      reason: "退勤の押し忘れ",
    });
    expect(logs[2]).toMatchObject({
      actorId: "E003",
      actorRoles: ["employee", "manager"],
      after: "承認済み",
      reason: "確認した",
    });
    expect(logs[3]).toMatchObject({
      targetId: "E004-2026-11",
      before: "締め済み",
      after: "未確定",
      reason: "直し漏れ",
    });
    expect(logs[4]).toMatchObject({ before: "本人が確定", after: "未確定" });
    expect(logs[5]).toMatchObject({ before: "月末", after: "20日" });
  });

  it("AC-I02 監査は期間と人で検索でき、CSVで出せる", async () => {
    const { dependencies, setNow } = await setup();
    operate(dependencies);
    setNow("2026-12-26T01:00:00Z");
    recordPunch(dependencies, {
      employeeId: "E009",
      kind: "clockIn",
      location: "office",
    });
    const auditor = find(dependencies, "E010");

    const byPerson = searchAuditLogs(dependencies, auditor, {
      actorId: "E004",
    });
    expect(byPerson.map((log) => log.action)).toEqual([
      "request.submit",
      "punch",
    ]);
    const byPeriod = searchAuditLogs(dependencies, auditor, {
      from: "2026-12-26",
      to: "2026-12-26",
    });
    expect(byPeriod.map((log) => log.actorId)).toEqual(["E009"]);

    const csv = toAuditCsv(
      byPerson,
      dependencies.repositories.employees.list(),
    );
    const [header, first] = csv.replace("﻿", "").split("\r\n");
    expect(header).toBe(
      "日時,操作した人,氏名,権限,操作,対象,変更前,変更後,理由,詳細,対象の番号,印",
    );
    expect(first).toMatch(/^2026-12-25 08:30,E004,田中 翔太,従業員,申請,/);
    // 最後の列は記録の印。要件 I-06
    expect(first).toMatch(/,[0-9a-f]{64}$/);
  });

  it("AC-I02 I-03 期間は日本の日付で両端の日を含めて探す", async () => {
    // 日本の 2026-12-26 00:00 と 23:59、2026-12-27 00:00 に打刻する
    const { dependencies, setNow } = await setup("2026-12-25T15:00:00Z");
    recordPunch(dependencies, {
      employeeId: "E009",
      kind: "clockIn",
      location: "office",
    });
    setNow("2026-12-26T14:59:00Z");
    recordPunch(dependencies, {
      employeeId: "E009",
      kind: "clockOut",
      location: "office",
    });
    setNow("2026-12-26T15:00:00Z");
    recordPunch(dependencies, {
      employeeId: "E009",
      kind: "clockIn",
      location: "office",
    });

    const found = searchAuditLogs(dependencies, find(dependencies, "E010"), {
      actorId: "E009",
      from: "2026-12-26",
      to: "2026-12-26",
    });
    // 新しい順に出る
    expect(found.map((log) => log.occurredAt)).toEqual([
      "2026-12-26T14:59:00.000Z",
      "2026-12-25T15:00:00.000Z",
    ]);
  });

  it("監査とシステム管理者のほかは、監査ログを見られない", async () => {
    const { dependencies } = await setup();
    expect(() =>
      searchAuditLogs(dependencies, find(dependencies, "E002"), {}),
    ).toThrow(AuditViewRuleError);
    expect(() =>
      searchAuditLogs(dependencies, find(dependencies, "E001"), {}),
    ).not.toThrow();
  });

  it("AC-I03 監査ログの保存先には、追記と読み出ししかない", async () => {
    const { dependencies } = await setup();
    expect(Object.keys(dependencies.repositories.auditLogs).sort()).toEqual([
      "append",
      "list",
    ]);
  });
});

describe("監査ログの書き換えの確かめ（I-06）", () => {
  it("AC-I06 監査が確かめると、跡が無いことと最後の印が分かり、確かめたことも残る", async () => {
    const { dependencies } = await setup();
    operate(dependencies);
    const before = dependencies.repositories.auditLogs.list();
    const report = verifyAuditLogs(dependencies, find(dependencies, "E010"));
    expect(report.problems).toEqual([]);
    expect(report.totalCount).toBe(before.length);
    expect(report.lastHash).toBe(before.at(-1)?.hash);
    const last = dependencies.repositories.auditLogs.list().at(-1);
    expect(last).toMatchObject({
      action: "auditLog.verify",
      actorId: "E010",
      after: report.lastHash,
      previousHash: report.lastHash,
    });
  });

  it("AC-I06 保存の中身を直接書き換えると、確かめた時に見つかる", async () => {
    const { dependencies, store } = await setupWithStore();
    operate(dependencies);
    const logs = store.read<AuditLog>("auditLogs");
    store.write(
      "auditLogs",
      logs.map((log, index) =>
        index === 0 ? { ...log, detail: "書き換えた" } : log,
      ),
    );
    const report = verifyAuditLogs(dependencies, find(dependencies, "E010"));
    expect(
      report.problems.map(({ position, kind }) => [position, kind]),
    ).toEqual([[1, "edited"]]);
  });

  it("AC-I06 従業員は確かめられない", async () => {
    const { dependencies } = await setup();
    expect(() =>
      verifyAuditLogs(dependencies, find(dependencies, "E004")),
    ).toThrow(AuditViewRuleError);
  });
});
