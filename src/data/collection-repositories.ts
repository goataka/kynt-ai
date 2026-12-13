import type { AuditLog } from "../domain/audit-log";
import type { Employee } from "../domain/employee";
import type { Punch } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";
import {
  defaultCompanySettings,
  type CompanySettings,
} from "../domain/company-settings";
import type { WorkStyle } from "../domain/work-style";
import type { Credential } from "../domain/credential";
import type { MonthlyRecord } from "../domain/monthly-record";
import type { MonthlyClose } from "../domain/monthly-close";
import type { ShiftAssignment } from "../domain/shift";
import { CollectionName, type CollectionStore } from "./collection-store";
import type { Repositories } from "./repositories";

function appendTo<T>(store: CollectionStore, name: CollectionName, item: T) {
  store.write(name, [...store.read<T>(name), item]);
}

function upsert<T extends Readonly<{ id: string }>>(
  store: CollectionStore,
  name: CollectionName,
  item: T,
) {
  const items = store.read<T>(name);
  const exists = items.some((existing) => existing.id === item.id);
  store.write(
    name,
    exists
      ? items.map((existing) => (existing.id === item.id ? item : existing))
      : [...items, item],
  );
}

/** 集まりを丸ごと読み書きする保存先の上に、リポジトリの約束を実装する */
export function createCollectionRepositories(
  store: CollectionStore,
): Repositories {
  return {
    employees: {
      list: () => store.read<Employee>(CollectionName.employees),
      save: (employee) => upsert(store, CollectionName.employees, employee),
    },
    punches: {
      append: (punch) => appendTo(store, CollectionName.punches, punch),
      listByEmployee: (employeeId) =>
        store
          .read<Punch>(CollectionName.punches)
          .filter((punch) => punch.employeeId === employeeId),
    },
    auditLogs: {
      append: (log) => appendTo(store, CollectionName.auditLogs, log),
      list: () => store.read<AuditLog>(CollectionName.auditLogs),
    },
    requests: {
      save: (request) => upsert(store, CollectionName.requests, request),
      list: () => store.read<AttendanceRequest>(CollectionName.requests),
    },
    workStyles: {
      save: (workStyle) => upsert(store, CollectionName.workStyles, workStyle),
      list: () => store.read<WorkStyle>(CollectionName.workStyles),
    },
    settings: {
      save: (settings) => upsert(store, CollectionName.settings, settings),
      get: () =>
        store.read<CompanySettings>(CollectionName.settings)[0] ??
        defaultCompanySettings,
    },
    credentials: {
      save: (credential) =>
        upsert(store, CollectionName.credentials, credential),
      find: (employeeId) =>
        store
          .read<Credential>(CollectionName.credentials)
          .find(({ id }) => id === employeeId),
    },
    monthlyRecords: {
      save: (record) => upsert(store, CollectionName.monthlyRecords, record),
      listByEmployee: (employeeId) =>
        store
          .read<MonthlyRecord>(CollectionName.monthlyRecords)
          .filter((record) => record.employeeId === employeeId)
          .sort((a, b) => a.month.localeCompare(b.month)),
    },
    monthlyCloses: {
      save: (close) => upsert(store, CollectionName.monthlyCloses, close),
      find: (employeeId, month) =>
        store
          .read<MonthlyClose>(CollectionName.monthlyCloses)
          .find((c) => c.employeeId === employeeId && c.month === month),
      list: () => store.read<MonthlyClose>(CollectionName.monthlyCloses),
    },
    shiftAssignments: {
      save: (assignment) =>
        upsert(store, CollectionName.shiftAssignments, assignment),
      remove: (id) =>
        store.write(
          CollectionName.shiftAssignments,
          store
            .read<ShiftAssignment>(CollectionName.shiftAssignments)
            .filter((assignment) => assignment.id !== id),
        ),
      listByEmployee: (employeeId) =>
        store
          .read<ShiftAssignment>(CollectionName.shiftAssignments)
          .filter((assignment) => assignment.employeeId === employeeId)
          .sort((a, b) => a.date.localeCompare(b.date)),
    },
  };
}
