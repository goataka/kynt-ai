import type { AuditLog } from "../domain/audit-log";
import type { Employee } from "../domain/employee";
import type { Punch } from "../domain/punch";
import { CollectionName, type CollectionStore } from "./collection-store";
import type { Repositories } from "./repositories";

function appendTo<T>(store: CollectionStore, name: CollectionName, item: T) {
  store.write(name, [...store.read<T>(name), item]);
}

function saveEmployee(store: CollectionStore, employee: Employee) {
  const others = store
    .read<Employee>(CollectionName.employees)
    .filter((existing) => existing.id !== employee.id);
  store.write(CollectionName.employees, [...others, employee]);
}

/** 集まりを丸ごと読み書きする保存先の上に、リポジトリの約束を実装する */
export function createCollectionRepositories(
  store: CollectionStore,
): Repositories {
  return {
    employees: {
      list: () => store.read<Employee>(CollectionName.employees),
      save: (employee) => saveEmployee(store, employee),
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
  };
}
