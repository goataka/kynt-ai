import { chainAuditLog } from "../domain/audit-chain";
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
import type { HealthInterviewRequest } from "../domain/health-interview";
import type { HealthMeasureRecord } from "../domain/health-measure";
import type { AbsenceDecision } from "../domain/absence-decision";
import type { OnCallDuty } from "../domain/on-call";
import type { PcLog } from "../domain/pc-log";
import { withFamilyLeaveTypes } from "../domain/family-leave";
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

/**
 * 人ごとに分けた値。読んだ配列が同じ間（保存先が変わっていない間）は分け直さない
 * 画面は1回の表示で人数分を探すため、毎回すべてを絞ると、人数の2乗で遅くなる。docs/references/data-volume.md
 */
function indexBy<T>(keyOf: (item: T) => string) {
  const indexes = new WeakMap<
    readonly T[],
    ReadonlyMap<string, readonly T[]>
  >();
  return (items: readonly T[], key: string): readonly T[] => {
    let index = indexes.get(items);
    if (!index) {
      const groups = new Map<string, T[]>();
      items.forEach((item) => {
        const group = groups.get(keyOf(item));
        if (group) group.push(item);
        else groups.set(keyOf(item), [item]);
      });
      index = groups;
      indexes.set(items, index);
    }
    return index.get(key) ?? [];
  };
}

/** 集まりを丸ごと読み書きする保存先の上に、リポジトリの約束を実装する */
export function createCollectionRepositories(
  store: CollectionStore,
): Repositories {
  const punchesOf = indexBy<Punch>((punch) => punch.employeeId);
  const monthlyRecordsOf = indexBy<MonthlyRecord>((r) => r.employeeId);
  const closesOf = indexBy<MonthlyClose>((c) => `${c.employeeId}:${c.month}`);
  const shiftsOf = indexBy<ShiftAssignment>((a) => a.employeeId);
  return {
    employees: {
      list: () => store.read<Employee>(CollectionName.employees),
      save: (employee) => upsert(store, CollectionName.employees, employee),
    },
    punches: {
      append: (punch) => appendTo(store, CollectionName.punches, punch),
      listByEmployee: (employeeId) =>
        punchesOf(store.read<Punch>(CollectionName.punches), employeeId),
    },
    auditLogs: {
      // 1つ前の記録の印をつなぐ。要件 I-06
      append: (log) => {
        const logs = store.read<AuditLog>(CollectionName.auditLogs);
        // 印の無い記録（前の版の書き出しから読み込んだ記録など）は飛ばし、印のある最後の記録につなぐ
        store.write(CollectionName.auditLogs, [
          ...logs,
          chainAuditLog(
            logs.findLast(({ hash }) => hash !== undefined),
            log,
          ),
        ]);
      },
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
      // 子の看護等休暇と介護休暇は法律の休暇なので、会社の種類に無い時も足す。要件 E-10
      get: () => {
        const settings =
          store.read<CompanySettings>(CollectionName.settings)[0] ??
          defaultCompanySettings;
        return {
          ...settings,
          leaveTypes: withFamilyLeaveTypes(settings.leaveTypes),
        };
      },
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
        monthlyRecordsOf(
          store.read<MonthlyRecord>(CollectionName.monthlyRecords),
          employeeId,
        ).toSorted((a, b) => a.month.localeCompare(b.month)),
    },
    monthlyCloses: {
      save: (close) => upsert(store, CollectionName.monthlyCloses, close),
      find: (employeeId, month) =>
        closesOf(
          store.read<MonthlyClose>(CollectionName.monthlyCloses),
          `${employeeId}:${month}`,
        )[0],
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
        shiftsOf(
          store.read<ShiftAssignment>(CollectionName.shiftAssignments),
          employeeId,
        ).toSorted((a, b) => a.date.localeCompare(b.date)),
    },
    healthInterviewRequests: {
      save: (request) =>
        upsert(store, CollectionName.healthInterviewRequests, request),
      list: () =>
        store.read<HealthInterviewRequest>(
          CollectionName.healthInterviewRequests,
        ),
    },
    onCallDuties: {
      save: (duty) => upsert(store, CollectionName.onCallDuties, duty),
      remove: (id) =>
        store.write(
          CollectionName.onCallDuties,
          store
            .read<OnCallDuty>(CollectionName.onCallDuties)
            .filter((duty) => duty.id !== id),
        ),
      listByEmployee: (employeeId) =>
        store
          .read<OnCallDuty>(CollectionName.onCallDuties)
          .filter((duty) => duty.employeeId === employeeId)
          .toSorted((a, b) => a.date.localeCompare(b.date)),
    },
    absenceDecisions: {
      save: (decision) =>
        upsert(store, CollectionName.absenceDecisions, decision),
      remove: (id) =>
        store.write(
          CollectionName.absenceDecisions,
          store
            .read<AbsenceDecision>(CollectionName.absenceDecisions)
            .filter((decision) => decision.id !== id),
        ),
      listByEmployee: (employeeId) =>
        store
          .read<AbsenceDecision>(CollectionName.absenceDecisions)
          .filter((decision) => decision.employeeId === employeeId)
          .toSorted((a, b) => a.date.localeCompare(b.date)),
    },
    healthMeasures: {
      save: (record) => upsert(store, CollectionName.healthMeasures, record),
      list: () =>
        store.read<HealthMeasureRecord>(CollectionName.healthMeasures),
    },
    pcLogs: {
      save: (log) => upsert(store, CollectionName.pcLogs, log),
      listByEmployee: (employeeId) =>
        store
          .read<PcLog>(CollectionName.pcLogs)
          .filter((log) => log.employeeId === employeeId),
    },
  };
}
