import { CollectionName, type CollectionStore } from "../data/collection-store";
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

/** 試しのデータの全員のパスワード。公開してよい試し用の値で、ほかでは使わない */
export const testPassword = "kynt-demo";

/** 試しのデータで、システムを使い始めた日とする日 */
export const testStartedOn = "2026-12-01";

/**
 * 読み込む時点で、まだ起きていないはずの記録を除く。試しのデータは決まった日付で作ってあるため、
 * 本当の今日より先の打刻や申請があると、今日の打刻が先に埋まって打刻できない。不具合 D-008
 * 打刻と申請と月の締めは今より後のものを除き、今より後に決めた申請は承認待ちに戻す。シフトと休暇の予定は先の日付でも残す
 */
export function testRecordsUpTo(now: Date) {
  const punches = testPunches.filter((p) => new Date(p.punchedAt) <= now);
  const requests = testRequests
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
  const monthlyCloses = testMonthlyCloses.filter(
    (c) => new Date(c.updatedAt) <= now,
  );
  return { punches, requests, monthlyCloses };
}

/**
 * 今のデータを消し、試しのデータに置き換える。パスワードはここで発行する
 * 監査ログは消さずに残す。要件 I-02、AC-I03
 */
export async function loadTestData(store: CollectionStore, now: Date) {
  const changedAt = now.toISOString();
  const upToNow = testRecordsUpTo(now);
  const credentials = await Promise.all(
    testEmployees.map(({ id }) =>
      createCredential(id, testPassword, changedAt),
    ),
  );
  const collections: Readonly<Record<CollectionName, readonly unknown[]>> = {
    employees: testEmployees,
    punches: upToNow.punches,
    auditLogs: store.read(CollectionName.auditLogs),
    requests: upToNow.requests,
    workStyles: testWorkStyles,
    settings: [
      {
        ...defaultCompanySettings,
        companyName: "試験株式会社",
        demoData: true,
        startedOn: testStartedOn,
      },
    ],
    credentials,
    monthlyRecords: testMonthlyRecords,
    monthlyCloses: upToNow.monthlyCloses,
    shiftAssignments: testShiftAssignments,
  };
  Object.values(CollectionName).forEach((name) =>
    store.write(name, collections[name]),
  );
}
