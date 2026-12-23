import { createCollectionRepositories } from "../data/collection-repositories";
import { canDecide } from "../domain/approval";
import { CollectionName } from "../data/collection-store";
import {
  createLocalStorageStore,
  storageKey,
} from "../data/local-storage/local-storage-store";
import { releaseKeyPrefix } from "../data/local-storage/browser-storage";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { searchAuditLogs, toAuditCsv } from "../usecases/audit-view";
import { createCredential } from "../usecases/auth";
import type { Dependencies } from "../usecases/dependencies";
import { closesAwaitingApproval } from "../usecases/monthly-close";
import { noticesFor } from "../usecases/notices";
import { overtimeReportOf } from "../usecases/overtime";
import { payrollCsvFileOf } from "../usecases/payroll";
import { recordPunch } from "../usecases/punch";
import { decideRequest } from "../usecases/requests";
import { statusSummaryOf, todayStatusOf } from "../usecases/status-summary";
import { monthlyTimesheetOf } from "../usecases/timesheet";
import {
  createVolumeData,
  storageSizeOf,
  type VolumeCollections,
  volumeAdminId,
  volumeMonth,
  volumeNow,
} from "./volume-data";

/** 公開版の保存のキー。画面は、この接頭辞の付いたキーを読む（browser-storage.ts） */
const releaseKey = (name: CollectionName) =>
  `${releaseKeyPrefix}${storageKey(name)}`;

/**
 * データの量。人数ごとに、LocalStorage に置いた時の大きさと、主なユースケースの時間を測り、ログに出す
 * 結果と読み方は docs/references/data-volume.md。画面の時間は e2e/data-volume.spec.ts で測る
 * 時間の上限は、普段のテストを落とさないよう緩くしてある。遅くなりすぎた時だけ落ちる
 */

/** 上限の無い LocalStorage。容量の上限は数えるだけにして、時間だけを測る */
function unlimitedStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
  };
}

function timed<T>(work: () => T) {
  const start = performance.now();
  const result = work();
  return { result, ms: Math.round(performance.now() - start) };
}

const counts = (process.env.VOLUME_COUNTS ?? "100,300,1000")
  .split(",")
  .map(Number);

/** データを上限の無い保存先に入れ、ユースケースを動かす準備をする */
function prepare(data: VolumeCollections) {
  const storage = unlimitedStorage();
  const store = createLocalStorageStore(storage);
  Object.values(CollectionName).forEach((name) =>
    store.write(name, data[name]),
  );
  let sequence = 0;
  const dependencies: Dependencies = {
    repositories: createCollectionRepositories(store),
    now: () => new Date(volumeNow),
    createId: () => `measure-${++sequence}`,
  };
  return { store, dependencies };
}

describe("データの量（AC-K03、K-01、K-09）", () => {
  const results: string[] = [];
  afterAll(() => {
    process.stdout.write(
      `${["データの量の測定（Vitest）", ...results].join("\n")}\n`,
    );
  });

  it.each(counts)(
    "%i人の1か月分の容量と時間を測る",
    async (count) => {
      const credential = await createCredential(
        volumeAdminId,
        "volume-test",
        "2026-10-01T00:00:00.000Z",
      );
      const data = createVolumeData(count, credential);
      const size = storageSizeOf(data, releaseKey);

      const { store, dependencies } = prepare(data);
      const admin = (data.employees as Employee[])[0] as Employee;
      const someone = (data.employees as Employee[])[count - 1] as Employee;
      const today = toBusinessDate(new Date(volumeNow));

      const timesheet = timed(() =>
        monthlyTimesheetOf(dependencies, someone, volumeMonth),
      );
      const overtime = timed(() =>
        (data.employees as Employee[]).map((e) =>
          overtimeReportOf(dependencies, e, volumeMonth, today),
        ),
      );
      const payroll = timed(() =>
        payrollCsvFileOf(dependencies, admin, volumeMonth, {
          unconfirmedAccepted: true,
        }),
      );
      const audit = timed(() => {
        const logs = searchAuditLogs(dependencies, admin, {
          from: `${volumeMonth}-01`,
          to: today,
        });
        return toAuditCsv(logs, data.employees as Employee[]);
      });
      const status = timed(() =>
        statusSummaryOf(dependencies, admin, volumeMonth),
      );
      // 今日の出勤の状況は、1人ずつ今日の入る月の勤務表を計算する（M-02、D-041）
      const todayStatus = timed(() => todayStatusOf(dependencies, admin));
      const notices = timed(() => noticesFor(dependencies, admin));
      const ownNotices = timed(() => noticesFor(dependencies, someone));
      const punch = timed(() =>
        store.transaction(() =>
          recordPunch(
            {
              ...dependencies,
              now: () => new Date("2026-12-01T09:00:00+09:00"),
            },
            { employeeId: someone.id, kind: "clockIn", location: "office" },
          ),
        ),
      );

      expect(payroll.result.content.split("\r\n").length).toBeGreaterThan(
        count,
      );
      // 緩い上限。人数の2乗で遅くなった時（直す前は1000人で数分）だけ落ちる
      [
        timesheet,
        overtime,
        payroll,
        audit,
        status,
        todayStatus,
        notices,
        ownNotices,
        punch,
      ].forEach(({ ms }) => expect(ms).toBeLessThan(60_000));
      results.push(
        [
          `${count}人`,
          `打刻${(data.punches as unknown[]).length}件`,
          `申請${(data.requests as unknown[]).length}件`,
          `監査ログ${(data.auditLogs as unknown[]).length}件`,
          `文字数${size.characters}`,
          `UTF-16 ${(size.utf16Bytes / 1024 / 1024).toFixed(2)}MiB`,
          `内訳 ${JSON.stringify(size.byCollection)}`,
          `勤務表1人${timesheet.ms}ms`,
          `36協定${overtime.ms}ms`,
          `給与CSV${payroll.ms}ms`,
          `監査ログの検索とCSV${audit.ms}ms`,
          `状況${status.ms}ms`,
          `今日の出勤の状況${todayStatus.ms}ms`,
          `知らせ（管理者）${notices.ms}ms`,
          `知らせ（従業員）${ownNotices.ms}ms`,
          `打刻1回${punch.ms}ms`,
        ].join(" "),
      );
    },
    600_000,
  );
  /** 実証版の上限の想定。30人で3か月（2026年9月から11月）、11月は月末の様子 */
  it("上限の想定（30人で3か月）で、打刻、月の集計、承認の一覧、CSVの時間を測る（K-01）", async () => {
    const count = 30;
    const credential = await createCredential(
      volumeAdminId,
      "volume-test",
      "2026-10-01T00:00:00.000Z",
    );
    const data = createVolumeData(count, credential, {
      months: 3,
      monthEnd: true,
    });
    const size = storageSizeOf(data, releaseKey);
    const { store, dependencies } = prepare(data);
    const everyone = data.employees as Employee[];
    const admin = everyone[0] as Employee;
    const manager = everyone[1] as Employee;
    const someone = everyone[count - 1] as Employee;
    const today = toBusinessDate(new Date(volumeNow));

    const punch = timed(() =>
      store.transaction(() =>
        recordPunch(
          {
            ...dependencies,
            now: () => new Date("2026-12-01T09:00:00+09:00"),
          },
          { employeeId: someone.id, kind: "clockIn", location: "office" },
        ),
      ),
    );
    const timesheet = timed(() =>
      monthlyTimesheetOf(dependencies, someone, volumeMonth),
    );
    const overtime = timed(() =>
      everyone.map((e) =>
        overtimeReportOf(dependencies, e, volumeMonth, today),
      ),
    );
    const approvals = timed(() => {
      const employees = dependencies.repositories.employees.list();
      const requests = dependencies.repositories.requests
        .list()
        .filter(
          (r) =>
            r.status === "pending" &&
            canDecide(r, manager.id, employees, today),
        );
      return {
        requests,
        closes: closesAwaitingApproval(dependencies, manager),
      };
    });
    const firstPending = approvals.result.requests[0];
    const approve = timed(() =>
      store.transaction(() =>
        decideRequest(dependencies, {
          requestId: firstPending?.id ?? "",
          deciderId: manager.id,
          decision: "approved",
          comment: "",
        }),
      ),
    );
    const payroll = timed(() =>
      payrollCsvFileOf(dependencies, admin, volumeMonth, {
        unconfirmedAccepted: true,
      }),
    );
    const audit = timed(() => {
      const logs = searchAuditLogs(dependencies, admin, {
        from: "2026-09-01",
        to: today,
      });
      return toAuditCsv(logs, everyone);
    });
    const status = timed(() =>
      statusSummaryOf(dependencies, admin, volumeMonth),
    );
    const notices = timed(() => noticesFor(dependencies, admin));

    // 上長は、部下9人の申請と月の確定を承認できる
    expect(approvals.result.requests).toHaveLength(9);
    expect(approvals.result.closes).toHaveLength(9);
    // 30人で3か月は、Chrome の上限（約524万文字）の8割より少ない
    expect(size.characters).toBeLessThan(5_242_880 * 0.8);
    [
      punch,
      timesheet,
      overtime,
      approvals,
      approve,
      payroll,
      audit,
      status,
      notices,
    ].forEach(({ ms }) => expect(ms).toBeLessThan(60_000));
    results.push(
      [
        `${count}人3か月`,
        `打刻${(data.punches as unknown[]).length}件`,
        `申請${(data.requests as unknown[]).length}件`,
        `監査ログ${(data.auditLogs as unknown[]).length}件`,
        `文字数${size.characters}`,
        `打刻1回${punch.ms}ms`,
        `勤務表1人${timesheet.ms}ms`,
        `36協定${overtime.ms}ms`,
        `承認の一覧${approvals.ms}ms`,
        `承認1件${approve.ms}ms`,
        `給与CSV${payroll.ms}ms`,
        `監査ログの検索とCSV（3か月）${audit.ms}ms`,
        `状況${status.ms}ms`,
        `知らせ（管理者）${notices.ms}ms`,
      ].join(" "),
    );
  }, 600_000);
});
