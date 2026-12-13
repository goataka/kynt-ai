import type { Employee } from "../domain/employee";
import type { WorkStyle } from "../domain/work-style";
import { createCredential } from "../usecases/auth";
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
    workStyleId: "W01",
  },
  {
    id: "demo-manager",
    name: "試し 花子",
    department: "営業部",
    managerId: undefined,
    delegateId: "demo-hr",
    roles: ["employee", "manager"],
    hireDate: "2015-04-01",
    workStyleId: "W05",
  },
  {
    id: "demo-hr",
    name: "試し 次郎",
    department: "人事部",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "hr"],
    hireDate: "2018-10-01",
    workStyleId: "W01",
  },
  {
    id: "demo-auditor",
    name: "試し 三郎",
    department: "内部監査室",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "auditor"],
    hireDate: "2019-04-01",
    workStyleId: "W01",
  },
  {
    id: "demo-admin",
    name: "試し 四郎",
    department: "情報システム部",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "admin"],
    hireDate: "2020-07-01",
    workStyleId: "W01",
  },
];

/** 試しの勤務形態。試しのデータの設計 W01〜W06 に合わせる */
export const demoWorkStyles: readonly WorkStyle[] = [
  {
    id: "W01",
    name: "固定時間",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W02",
    name: "短時間",
    kind: "fixed",
    scheduledMinutes: 360,
    deemedMinutes: 0,
  },
  {
    id: "W03",
    name: "フレックス",
    kind: "flex",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W04",
    name: "裁量労働",
    kind: "discretionary",
    scheduledMinutes: 480,
    deemedMinutes: 540,
  },
  {
    id: "W05",
    name: "管理監督者",
    kind: "manager",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W06",
    name: "シフト",
    kind: "shift",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
];

/** 試しのデータの全員のパスワード。公開してよい試し用の値で、ほかでは使わない */
export const demoPassword = "kynt-demo";

export async function loadDemoData(dependencies: Dependencies) {
  const { repositories, now } = dependencies;
  demoWorkStyles.forEach((style) => repositories.workStyles.save(style));
  demoEmployees.forEach((employee) => repositories.employees.save(employee));
  const changedAt = now().toISOString();
  const credentials = await Promise.all(
    demoEmployees.map(({ id }) =>
      createCredential(id, demoPassword, changedAt),
    ),
  );
  credentials.forEach((credential) =>
    repositories.credentials.save(credential),
  );
}
