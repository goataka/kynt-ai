import {
  isDateText,
  toBusinessDate,
  toBusinessTime,
} from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { pcLogIdOf, type PcLog } from "../domain/pc-log";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { parseCsv } from "./csv";
import type { Dependencies } from "./dependencies";

export class PcLogRuleError extends Error {}

/** CSVの見出し。会社のパソコンの管理の仕組みから、この4列で書き出してもらう */
export const pcLogCsvHeader = ["番号", "日付", "ログオン", "ログオフ"] as const;

const timePattern = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** 日本の日付と時刻から ISO の時刻を作る。ログオフがログオンより前の時刻なら翌日とする */
const instantOf = (date: string, time: string, after?: string) => {
  const iso = new Date(`${date}T${time.padStart(5, "0")}:00+09:00`);
  if (after !== undefined && iso.toISOString() <= after) {
    iso.setUTCDate(iso.getUTCDate() + 1);
  }
  return iso.toISOString();
};

/**
 * パソコンの使用時間の記録を、CSVから読み込む。人事・労務とシステム管理者だけができる。要件 A-08、AC-A09
 * 1行目は見出し。番号、日付（YYYY-MM-DD）、最初のログオン（HH:MM）、最後のログオフ（HH:MM、空でもよい）
 * 1行でも誤りがあれば1件も読み込まない。同じ人と日は置き換える。読み込んだことを監査ログに残す
 */
export function importPcLogs(
  dependencies: Dependencies,
  given: Employee,
  csv: string,
) {
  const actor = actorOf(dependencies, given.id, "パソコンの記録を読み込む");
  if (!actor.roles.includes("hr") && !actor.roles.includes("admin")) {
    throw new PcLogRuleError(
      "パソコンの記録を読み込めるのは、人事・労務とシステム管理者です。",
    );
  }
  const [header, ...rows] = parseCsv(csv).filter((row) =>
    row.some((cell) => cell.trim() !== ""),
  );
  if (header?.join(",") !== pcLogCsvHeader.join(",")) {
    throw new PcLogRuleError(
      `1行目は「${pcLogCsvHeader.join(",")}」の見出しにしてください。`,
    );
  }
  const ids = new Set(
    dependencies.repositories.employees.list().map(({ id }) => id),
  );
  const problems: string[] = [];
  const logs: PcLog[] = rows.flatMap((row, index) => {
    const line = index + 2;
    const [employeeId = "", date = "", logon = "", logoff = ""] = row.map(
      (cell) => cell.trim(),
    );
    if (!ids.has(employeeId)) {
      problems.push(`${line}行目：番号「${employeeId}」の従業員がいません。`);
      return [];
    }
    if (!isDateText(date)) {
      problems.push(`${line}行目：日付は年-月-日で入れてください。`);
      return [];
    }
    if (
      !timePattern.test(logon) ||
      (logoff !== "" && !timePattern.test(logoff))
    ) {
      problems.push(`${line}行目：ログオンとログオフは時:分で入れてください。`);
      return [];
    }
    const logonAt = instantOf(date, logon);
    return [
      {
        id: pcLogIdOf(employeeId, date),
        employeeId,
        date,
        logonAt,
        logoffAt: logoff === "" ? undefined : instantOf(date, logoff, logonAt),
      },
    ];
  });
  if (problems.length > 0) throw new PcLogRuleError(problems.join("\n"));
  // 同じ人と日を置き換える時は、前の値を1件ずつ監査ログに残す。差を消したことを後で追えるようにする。D-051、AC-A15
  const time = (iso: string | undefined) =>
    iso === undefined
      ? "なし"
      : `${toBusinessDate(iso)} ${toBusinessTime(iso)}`;
  const describe = (log: PcLog) =>
    `ログオン ${time(log.logonAt)}、ログオフ ${time(log.logoffAt)}`;
  logs.forEach((log) => {
    const before = dependencies.repositories.pcLogs
      .listByEmployee(log.employeeId)
      .find(({ date }) => date === log.date);
    dependencies.repositories.pcLogs.save(log);
    if (before === undefined || describe(before) === describe(log)) return;
    recordAudit(dependencies, {
      actorId: actor.id,
      action: "pcLog.replace",
      targetId: log.employeeId,
      detail: `${log.employeeId} ${log.date}`,
      before: describe(before),
      after: describe(log),
    });
  });
  const dates = logs.map(({ date }) => date).toSorted();
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "pcLog.import",
    targetId: "pcLogs",
    detail:
      logs.length === 0
        ? "0件"
        : `${logs.length}件（${dates[0]}から${dates.at(-1)}）`,
  });
  return logs.length;
}
