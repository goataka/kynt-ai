import type { CollectionName } from "../data/collection-store";
import type { AuditLog } from "../domain/audit-log";
import { defaultCompanySettings } from "../domain/company-settings";
import type { Credential } from "../domain/credential";
import type { Employee } from "../domain/employee";
import type { MonthlyClose } from "../domain/monthly-close";
import type { MonthlyRecord } from "../domain/monthly-record";
import {
  punchKindLabels,
  workLocationLabels,
  type Punch,
  type PunchKind,
  type WorkLocation,
} from "../domain/punch";
import {
  requestKindLabels,
  requestStatusLabels,
  type AttendanceRequest,
} from "../domain/request";
import type { Role } from "../domain/role";
import type { WorkStyle } from "../domain/work-style";
import { toStoredJson } from "../data/local-storage/local-storage-store";

/**
 * データの量を測るための、架空の大量データ。画面からは使わず、テストと画面の自動確認からだけ使う
 * 人と会社はすべて架空で、名前は「試験 0001」のような番号だけにする
 * 既定では1か月（2026年11月）分の打刻、申請、休暇、監査ログと、前の月の締めと合計を作る
 * 月の数を変えると、11月で終わる複数の月を作り、最後の月より前は締め済みにする
 * 結果は docs/references/data-volume.md
 */
export const volumeMonth = "2026-11";

/** この日時に開くと、対象の月の最後の日の夜になる。日本時間 */
export const volumeNow = "2026-11-30T21:00:00+09:00";

/** 1人めはシステム管理者、人事・労務、監査、経営者を兼ねる。画面の自動確認ではこの人でログインする */
export const volumeAdminId = "V0001";

export type VolumeCollections = Readonly<
  Record<CollectionName, readonly unknown[]>
>;

/** 10人ごとに1人の上長を置く */
const teamSize = 10;

const pad = (value: number, length: number) =>
  String(value).padStart(length, "0");

/** 決まった値の、UUID と同じ長さのID。画面は crypto.randomUUID で作るので、容量を同じにする */
function idFactory() {
  let sequence = 0;
  return () => {
    sequence += 1;
    return `00000000-0000-4000-8000-${pad(sequence, 12)}`;
  };
}

const instant = (date: string, time: string) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();

/** 月を足し引きする。YYYY-MM */
function shiftMonth(month: string, by: number) {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, number - 1 + by, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1, 2)}`;
}

/** 対象の月の、土日と祝日を除いた日 */
function workDates(target: string) {
  const { holidays } = defaultCompanySettings.calendar;
  const [year, month] = target.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from(
    { length: days },
    (_, i) => `${target}-${pad(i + 1, 2)}`,
  ).filter((date) => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    return weekday !== 0 && weekday !== 6 && !holidays.includes(date);
  });
}

const workStyles: readonly WorkStyle[] = [
  {
    id: "W01",
    name: "固定時間",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W03",
    name: "フレックス",
    kind: "flex",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    coreStartTime: "11:00",
    coreEndTime: "15:00",
  },
];

function employeesOf(count: number): Employee[] {
  return Array.from({ length: count }, (_, i) => {
    const number = i + 1;
    const id = `V${pad(number, 4)}`;
    const isAdmin = number === 1;
    const isManager = !isAdmin && number % teamSize === 2;
    // 上長は、その人より前で、いちばん近い上長。上長と最初の人は管理者の下
    const managerNumber =
      isAdmin || isManager
        ? 1
        : Math.max(2, Math.floor((number - 2) / teamSize) * teamSize + 2);
    const roles: Role[] = isAdmin
      ? ["employee", "admin", "hr", "auditor", "executive"]
      : isManager
        ? ["employee", "manager"]
        : ["employee"];
    return {
      id,
      name: `試験 ${pad(number, 4)}`,
      department: `部署${pad(Math.floor(i / 100) + 1, 2)}`,
      managerId: isAdmin ? undefined : `V${pad(managerNumber, 4)}`,
      delegateId: undefined,
      roles,
      hireDate: "2020-04-01",
      workStyleId: number % 5 === 0 ? "W03" : "W01",
    };
  });
}

type Generated = {
  punches: Punch[];
  requests: AttendanceRequest[];
  auditLogs: AuditLog[];
};

function punchesOf(
  employee: Employee,
  index: number,
  createId: () => string,
  out: Generated,
  month: string,
) {
  const dates = workDates(month);
  dates.forEach((date, day) => {
    // 月に1日は年次有給休暇。その日は打刻しない
    if (day === index % dates.length && index % 2 === 0) return;
    // 残業は0から3時間。人と日で変える
    const overtime = (index + day) % 4;
    const location: WorkLocation =
      (index + day) % 5 === 0 ? "remote" : "office";
    const times: readonly (readonly [PunchKind, string])[] = [
      ["clockIn", "09:00"],
      ["breakStart", "12:00"],
      ["breakEnd", "13:00"],
      ["clockOut", `${18 + overtime}:${pad((index * 7) % 60, 2)}`],
    ];
    out.auditLogs.push(loginLog(employee, date, createId));
    times.forEach(([kind, time]) => {
      const punch: Punch = {
        id: createId(),
        employeeId: employee.id,
        kind,
        location,
        punchedAt: instant(date, time),
      };
      out.punches.push(punch);
      out.auditLogs.push({
        id: createId(),
        actorId: employee.id,
        actorRoles: employee.roles,
        action: "punch",
        targetId: punch.id,
        occurredAt: punch.punchedAt,
        detail: `${kind} ${location}`,
        after: `${punchKindLabels[kind]} ${workLocationLabels[location]} ${punch.punchedAt}`,
      });
    });
  });
}

function loginLog(
  employee: Employee,
  date: string,
  createId: () => string,
): AuditLog {
  return {
    id: createId(),
    actorId: employee.id,
    actorRoles: employee.roles,
    action: "login",
    targetId: employee.id,
    occurredAt: instant(date, "08:55"),
    detail: "",
  };
}

/** 1人に月3件：残業の申請2件と、休暇の申請1件（2人に1人）。すべて上長が承認した */
function requestsOf(
  employee: Employee,
  index: number,
  createId: () => string,
  out: Generated,
  month: string,
) {
  const dates = workDates(month);
  const items: AttendanceRequest[] = [0, 1].map((n) => {
    const targetDate = dates[(index + 1 + n * 7) % dates.length] as string;
    return {
      id: createId(),
      applicantId: employee.id,
      kind: "overtime",
      targetDate,
      reason: "月末の資料の準備",
      correctedPunch: undefined,
      plannedMinutes: 120,
      status: "approved",
      requestedAt: instant(targetDate, "10:00"),
      deciderId: employee.managerId,
      decidedAt: instant(targetDate, "11:00"),
      decisionComment: "",
    };
  });
  if (index % 2 === 0) {
    const targetDate = dates[index % dates.length] as string;
    items.push({
      id: createId(),
      applicantId: employee.id,
      kind: "leave",
      targetDate,
      reason: "私用のため",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: "full" },
      status: "approved",
      requestedAt: instant(targetDate, "08:30"),
      deciderId: employee.managerId,
      decidedAt: instant(targetDate, "08:45"),
      decisionComment: "",
    });
  }
  items.forEach((request) => {
    out.requests.push(request);
    const described = `${requestKindLabels[request.kind]} ${request.targetDate}`;
    out.auditLogs.push(
      {
        id: createId(),
        actorId: employee.id,
        actorRoles: employee.roles,
        action: "request.submit",
        targetId: request.id,
        occurredAt: request.requestedAt,
        detail: `${request.kind} ${request.targetDate} ${request.reason}`,
        after: described,
        reason: request.reason,
      },
      {
        id: createId(),
        actorId: request.deciderId ?? volumeAdminId,
        actorRoles: ["employee", "manager"],
        action: "request.approved",
        targetId: request.id,
        occurredAt: request.decidedAt ?? request.requestedAt,
        detail: "",
        before: `${described} ${requestStatusLabels.pending}`,
        after: requestStatusLabels.approved,
        reason: "",
      },
    );
  });
}

/**
 * 月末の様子。管理者のほかの全員が、最後の月の残業の申請を1件出して承認を待ち、その月を本人が確定した
 * 上長の承認の一覧に、申請と月の確定が並ぶ
 */
function monthEndOf(
  employee: Employee,
  createId: () => string,
  out: Generated,
  month: string,
) {
  const dates = workDates(month);
  const targetDate = dates[dates.length - 1] as string;
  const request: AttendanceRequest = {
    id: createId(),
    applicantId: employee.id,
    kind: "overtime",
    targetDate,
    reason: "締めの前の作業",
    correctedPunch: undefined,
    plannedMinutes: 60,
    status: "pending",
    requestedAt: instant(targetDate, "17:00"),
    deciderId: undefined,
    decidedAt: undefined,
    decisionComment: "",
  };
  out.requests.push(request);
  out.auditLogs.push({
    id: createId(),
    actorId: employee.id,
    actorRoles: employee.roles,
    action: "request.submit",
    targetId: request.id,
    occurredAt: request.requestedAt,
    detail: `${request.kind} ${request.targetDate} ${request.reason}`,
    after: `${requestKindLabels[request.kind]} ${request.targetDate}`,
    reason: request.reason,
  });
}

export type VolumeOptions = Readonly<{
  /** 11月で終わる月の数。既定は1 */
  months?: number;
  /** 最後の月を月末の様子（承認待ちの申請と、本人の確定）にする */
  monthEnd?: boolean;
}>;

/**
 * 人数分のデータ。既定は1か月分。保存の形（LocalStorage の集まりごとの配列）で返す
 * credential は1人分を渡す。全員に同じハッシュを置く
 */
export function createVolumeData(
  count: number,
  credential: Credential,
  options: VolumeOptions = {},
): VolumeCollections {
  const { months: monthCount = 1, monthEnd = false } = options;
  const months = Array.from({ length: monthCount }, (_, i) =>
    shiftMonth(volumeMonth, i - monthCount + 1),
  );
  /** 使い始める前の月。移行した合計を置く */
  const migrated = shiftMonth(months[0] as string, -1);
  const createId = idFactory();
  const employees = employeesOf(count);
  const out: Generated = { punches: [], requests: [], auditLogs: [] };
  months.forEach((month) =>
    employees.forEach((employee, index) => {
      punchesOf(employee, index, createId, out, month);
      requestsOf(employee, index, createId, out, month);
    }),
  );
  const others = employees.filter(({ id }) => id !== volumeAdminId);
  if (monthEnd)
    others.forEach((employee) =>
      monthEndOf(employee, createId, out, volumeMonth),
    );
  // 監査ログは時刻の順に追記されるので、時刻で並べる
  out.auditLogs.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  // 全員に同じパスワードのハッシュを置く。量を測るための架空のデータなので、誰でも同じパスワードでログインできる
  const credentials: Credential[] = employees.map(({ id }) => ({
    ...credential,
    id,
  }));
  // 使い始める前の月と、最後の月より前は、全員が締め済み。使い始める前の月には移行した合計がある
  const closedMonths = [migrated, ...months.slice(0, -1)];
  const monthlyCloses: MonthlyClose[] = closedMonths.flatMap((month) =>
    employees.map(({ id }) => ({
      id: `${id}-${month}`,
      employeeId: id,
      month,
      stage: "closed" as const,
      updatedAt: instant(`${shiftMonth(month, 1)}-05`, "10:00"),
      updatedBy: volumeAdminId,
    })),
  );
  if (monthEnd)
    others.forEach(({ id }) =>
      monthlyCloses.push({
        id: `${id}-${volumeMonth}`,
        employeeId: id,
        month: volumeMonth,
        stage: "confirmed",
        updatedAt: instant(`${volumeMonth}-30`, "18:00"),
        updatedBy: id,
      }),
    );
  const monthlyRecords: MonthlyRecord[] = employees.map(({ id }) => ({
    id: `${id}-${migrated}`,
    employeeId: id,
    month: migrated,
    legalOvertimeMinutes: 1200,
    legalHolidayMinutes: 0,
    workingMinutes: 10800,
  }));
  return {
    employees,
    punches: out.punches,
    auditLogs: out.auditLogs,
    requests: out.requests,
    workStyles,
    settings: [{ ...defaultCompanySettings, startedOn: `${migrated}-01` }],
    credentials,
    monthlyRecords,
    monthlyCloses,
    shiftAssignments: [],
    healthInterviewRequests: [],
    healthMeasures: [],
    onCallDuties: [],
    absenceDecisions: [],
    pcLogs: [],
  };
}

/**
 * LocalStorage に置いた時の大きさ。キーと、置く文字（toStoredJson）の文字数を数える
 * Chrome と Firefox は1つのオリジンで約524万文字、Safari は約524万バイトが上限（docs/references/data-volume.md）
 * 置く文字は ASCII に収めるので、Safari でも1文字1バイトになる（AC-K23）
 */
export function storageSizeOf(
  collections: VolumeCollections,
  keyOf: (name: CollectionName) => string,
) {
  const byCollection = Object.fromEntries(
    Object.entries(collections).map(([name, items]) => [
      name,
      keyOf(name as CollectionName).length + toStoredJson(items).length,
    ]),
  ) as Record<CollectionName, number>;
  const characters = Object.values(byCollection).reduce((a, b) => a + b, 0);
  return { characters, utf16Bytes: characters * 2, byCollection };
}
