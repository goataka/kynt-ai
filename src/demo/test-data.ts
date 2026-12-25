import { CollectionName, type CollectionStore } from "../data/collection-store";
import { toBusinessDate } from "../domain/business-date";
import { addDays } from "../domain/calendar";
import { defaultCompanySettings } from "../domain/company-settings";
import type { Employee } from "../domain/employee";
import type { MonthlyClose } from "../domain/monthly-close";
import type { MonthlyRecord } from "../domain/monthly-record";
import type { Punch } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";
import type { Role } from "../domain/role";
import type { ShiftAssignment } from "../domain/shift";
import type { WorkStyle } from "../domain/work-style";
import { createCredential } from "../usecases/auth";
import raw from "./test-data.json";

/**
 * 試しのデータ。docs/requirements/test-data.md の設計による。人と会社はすべて架空
 * JSON は scripts/generate-test-data.mjs で作る
 */
type RawEmployee = Omit<Employee, "managerId" | "delegateId" | "roles"> &
  Readonly<{ managerId?: string; delegateId?: string; roles: string[] }>;

type RawRequest = Omit<
  AttendanceRequest,
  "correctedPunch" | "deciderId" | "decidedAt" | "kind" | "status"
> &
  Readonly<{
    kind: string;
    status: string;
    correctedPunch?: Omit<
      NonNullable<AttendanceRequest["correctedPunch"]>,
      "kind" | "location"
    > & { kind: string; location: string };
    deciderId?: string;
    decidedAt?: string;
  }>;

export const testEmployees: readonly Employee[] = (
  raw.collections.employees as RawEmployee[]
).map((e) => ({
  ...e,
  managerId: e.managerId,
  delegateId: e.delegateId,
  roles: e.roles as Role[],
}));

export const testWorkStyles = raw.collections.workStyles as WorkStyle[];

export const testPunches = raw.collections.punches as Punch[];

export const testRequests: readonly AttendanceRequest[] = (
  raw.collections.requests as RawRequest[]
).map((r) => ({
  ...r,
  kind: r.kind as AttendanceRequest["kind"],
  status: r.status as AttendanceRequest["status"],
  correctedPunch: r.correctedPunch as AttendanceRequest["correctedPunch"],
  deciderId: r.deciderId,
  decidedAt: r.decidedAt,
}));

export const testMonthlyRecords = (raw.collections.monthlyRecords ??
  []) as MonthlyRecord[];

export const testMonthlyCloses = (raw.collections.monthlyCloses ??
  []) as MonthlyClose[];

export const testShiftAssignments = (raw.collections.shiftAssignments ??
  []) as ShiftAssignment[];

/** 試しのデータの会社の名前。架空の会社 */
export const testCompanyName = "サンプル商事株式会社";

/** 試しのデータの版。会社や人、勤怠の中身を変えたら上げる。不具合 D-023 */
export const testDataVersion = 5;

/** 試しのデータの勤務先の一覧。架空の店舗と現場。要件 A-13 */
export const testWorkSites: readonly string[] = [
  "駅前店",
  "中央店",
  "北の現場",
];

/** 試しのデータの全員のパスワード。公開してよい試し用の値で、ほかでは使わない */
export const testPassword = "kynt-demo";

/** 試しのデータの、時間単位の年休の労使協定。架空 */
export const testHourlyLeaveAgreement =
  "時間単位の年次有給休暇に関する協定（2026-04-01締結）";

/** 試しのデータで、システムを使い始めた日とする日。2026年12月に読み込んだ時の日で、後の月では読み込む月の1日になる */
export const testStartedOn = "2026-12-01";

/** 試しのデータを作った月。この月の間に読み込む時は、日付をずらさない */
const testDataMonth = "2026-12";

/**
 * 作った月の最後の、すべての記録より後の時点（日本時間の12月31日19時）
 * 単体テストで2027年より後の時点を試す時に、日付をずらさずに読み込むために使う
 */
export const testDataMonthEnd = "2026-12-31T10:00:00Z";

const millisecondsPerDay = 86_400_000;

function addMonths(month: string, months: number) {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const index = year * 12 + monthNumber - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

function monthsBetween(from: string, to: string) {
  const [fromYear = 0, fromMonth = 1] = from.split("-").map(Number);
  const [toYear = 0, toMonth = 1] = to.split("-").map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

/**
 * 読み込む日に合わせて、試しのデータの日付をずらす量。不具合 D-014
 * 月は、作った月から読み込む月までの数。日は、作った月の1日が読み込む月の1日から7日の間に来る、7の倍数の日数で、曜日は変わらない
 */
export function testDataShift(now: Date) {
  const months = Math.max(
    0,
    monthsBetween(
      testDataMonth,
      toBusinessDate(now).slice(0, "YYYY-MM".length),
    ),
  );
  const firstDay = `${testDataMonth}-01`;
  const target = `${addMonths(testDataMonth, months)}-01`;
  const gap =
    (Date.parse(`${target}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) /
    millisecondsPerDay;
  return { months, days: Math.ceil(gap / 7) * 7 };
}

const instantPattern = /^\d{4}-\d{2}-\d{2}T/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const monthPattern = /^\d{4}-\d{2}$/;

/** 日時、日付、月の文字をずらす。id などの名前は、ほかの記録から指されるため変えない */
function shiftValue(
  value: unknown,
  key: string,
  shift: ReturnType<typeof testDataShift>,
): unknown {
  if (Array.isArray(value)) return value.map((v) => shiftValue(v, key, shift));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, shiftValue(v, k, shift)]),
    );
  }
  if (typeof value !== "string" || key === "id" || key.endsWith("Id")) {
    return value;
  }
  if (instantPattern.test(value)) {
    return new Date(
      Date.parse(value) + shift.days * millisecondsPerDay,
    ).toISOString();
  }
  if (datePattern.test(value)) return addDays(value, shift.days);
  if (monthPattern.test(value)) return addMonths(value, shift.months);
  return value;
}

function shifted<T>(
  records: readonly T[],
  shift: ReturnType<typeof testDataShift>,
) {
  return shiftValue(records, "", shift) as T[];
}

/**
 * 読み込む日に合わせて日付をずらした試しのデータ。2026年12月の間はそのまま
 * 2027年1月より後に読み込んでも、今の月の勤怠が空にならないようにする。不具合 D-014
 */
export function testDataFor(now: Date) {
  const shift = testDataShift(now);
  return {
    employees: shifted(testEmployees, shift),
    punches: shifted(testPunches, shift),
    requests: shifted(testRequests, shift),
    monthlyRecords: shifted(testMonthlyRecords, shift),
    monthlyCloses: shifted(testMonthlyCloses, shift),
    shiftAssignments: shifted(testShiftAssignments, shift),
    startedOn: `${addMonths(testDataMonth, shift.months)}-01`,
    // 36協定の対象期間も同じ月だけずらし、年の合計の場面を保つ
    agreementStartMonth:
      ((defaultCompanySettings.overtimeAgreement.startMonth -
        1 +
        shift.months) %
        12) +
      1,
    // 36協定の有効期間。試しのデータの月を含む1年の協定を届け出た会社とする（AC-F42、D-068）
    agreementValidFrom: `${addMonths(testAgreementFirstMonth, shift.months)}-01`,
    agreementValidTo: addDays(
      `${addMonths(testAgreementFirstMonth, shift.months + 12)}-01`,
      -1,
    ),
  };
}

/** 試しのデータの36協定の有効期間の最初の月。試しのデータの月（2026-12）を含む4月起算の1年 */
const testAgreementFirstMonth = "2026-04";

/**
 * 読み込む時点で、まだ起きていないはずの記録を除く。試しのデータは決まった日付で作ってあるため、
 * 本当の今日より先の打刻や申請があると、今日の打刻が先に埋まって打刻できない。不具合 D-008
 * 打刻と申請と月の締めは今より後のものを除き、今より後に決めた申請は承認待ちに戻す。シフトと休暇の予定は先の日付でも残す
 * 日付は、読み込む日に合わせてずらしてから除く。不具合 D-014
 */
export function testRecordsUpTo(now: Date) {
  const data = testDataFor(now);
  const punches = data.punches.filter((p) => new Date(p.punchedAt) <= now);
  const requests = data.requests
    .filter((r) => new Date(r.requestedAt) <= now)
    .map((r): AttendanceRequest =>
      r.decidedAt !== undefined && new Date(r.decidedAt) > now
        ? {
            ...r,
            status: "pending",
            deciderId: undefined,
            decidedAt: undefined,
            decisionComment: "",
          }
        : r,
    );
  const monthlyCloses = data.monthlyCloses.filter(
    (c) => new Date(c.updatedAt) <= now,
  );
  return { ...data, punches, requests, monthlyCloses };
}

/**
 * 今のデータを消し、試しのデータに置き換える。パスワードはここで発行する
 * 監査ログは消さずに残す。要件 I-02、AC-I03
 */
export async function loadTestData(store: CollectionStore, now: Date) {
  const changedAt = now.toISOString();
  const upToNow = testRecordsUpTo(now);
  // 全員が同じ公開の試し用のパスワードのため、ハッシュは1回だけ作り、番号だけを替えて配る
  // 人数が増えても、読み込みの時間が延びないようにする
  const shared = await createCredential("", testPassword, changedAt);
  const credentials = testEmployees.map(({ id }) => ({ ...shared, id }));
  const collections: Readonly<Record<CollectionName, readonly unknown[]>> = {
    employees: upToNow.employees,
    punches: upToNow.punches,
    auditLogs: store.read(CollectionName.auditLogs),
    requests: upToNow.requests,
    workStyles: testWorkStyles,
    settings: [
      {
        ...defaultCompanySettings,
        companyName: testCompanyName,
        demoData: true,
        demoDataVersion: testDataVersion,
        workSites: testWorkSites,
        // 時間単位の年休を申請で試せるよう、労使協定を入れておく（E-06、AC-E41）
        hourlyAnnualLeaveAgreement: testHourlyLeaveAgreement,
        startedOn: upToNow.startedOn,
        overtimeAgreement: {
          ...defaultCompanySettings.overtimeAgreement,
          startMonth: upToNow.agreementStartMonth,
          validFrom: upToNow.agreementValidFrom,
          validTo: upToNow.agreementValidTo,
        },
      },
    ],
    credentials,
    monthlyRecords: upToNow.monthlyRecords,
    monthlyCloses: upToNow.monthlyCloses,
    shiftAssignments: upToNow.shiftAssignments,
    healthInterviewRequests: [],
    pcLogs: [],
    healthMeasures: [],
    onCallDuties: [],
    absenceDecisions: [],
  };
  Object.values(CollectionName).forEach((name) =>
    store.write(name, collections[name]),
  );
}
