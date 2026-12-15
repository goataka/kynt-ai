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
 * 今のデータを消し、試しのデータに置き換える。パスワードはここで発行する
 * 監査ログは消さずに残す。要件 I-02、AC-I03
 */
export async function loadTestData(store: CollectionStore, now: Date) {
  const changedAt = now.toISOString();
  const credentials = await Promise.all(
    testEmployees.map(({ id }) =>
      createCredential(id, testPassword, changedAt),
    ),
  );
  const collections: Readonly<Record<CollectionName, readonly unknown[]>> = {
    employees: testEmployees,
    punches: testPunches,
    auditLogs: store.read(CollectionName.auditLogs),
    requests: testRequests,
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
    monthlyCloses: testMonthlyCloses,
    shiftAssignments: testShiftAssignments,
  };
  Object.values(CollectionName).forEach((name) =>
    store.write(name, collections[name]),
  );
}
