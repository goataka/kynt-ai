import type { Employee } from "../domain/employee";
import type { Dependencies } from "../usecases/dependencies";

/** 試しのデータ。実在の人ではない */
export const demoEmployees: readonly Employee[] = [
  {
    id: "demo-employee",
    name: "試し 一郎",
    department: "営業部",
    managerId: "demo-manager",
    delegateId: undefined,
    roles: ["employee"],
    hireDate: "2023-04-01",
  },
  {
    id: "demo-manager",
    name: "試し 花子",
    department: "営業部",
    managerId: undefined,
    delegateId: "demo-hr",
    roles: ["employee", "manager"],
    hireDate: "2015-04-01",
  },
  {
    id: "demo-hr",
    name: "試し 次郎",
    department: "人事部",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "hr"],
    hireDate: "2018-10-01",
  },
  {
    id: "demo-auditor",
    name: "試し 三郎",
    department: "内部監査室",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "auditor"],
    hireDate: "2019-04-01",
  },
  {
    id: "demo-admin",
    name: "試し 四郎",
    department: "情報システム部",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "admin"],
    hireDate: "2020-07-01",
  },
];

export function loadDemoEmployees(dependencies: Dependencies) {
  demoEmployees.forEach((employee) =>
    dependencies.repositories.employees.save(employee),
  );
}
