import type { Employee, EmployeeId } from "../domain/employee";
import { Role, roleLabels } from "../domain/role";
import type { WorkStyle } from "../domain/work-style";
import { recordAudit } from "./audit";
import { parseCsv, toCsv } from "./csv";
import type { Dependencies } from "./dependencies";

/**
 * 従業員の管理。要件 H-01、H-02、画面 S-13
 * 暫定：人事・労務とシステム管理者が登録と変更をできる。削除はせず、退職日で扱う
 * 暫定：システム管理者の権限を付けたり外したりできるのは、システム管理者だけ
 */
export class EmployeeRuleError extends Error {}

export function canManageEmployees(actor: Employee) {
  return actor.roles.includes("hr") || actor.roles.includes("admin");
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string) {
  if (!datePattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}

/** 番号は英数字とハイフンだけ。CSVと画面で扱いやすくするため。暫定 */
const idPattern = /^[A-Za-z0-9-]{1,20}$/;

/** 上長をたどって、自分に戻るか */
function makesCycle(
  employeeId: EmployeeId,
  managerId: EmployeeId | undefined,
  employees: readonly Employee[],
) {
  const seen = new Set<EmployeeId>([employeeId]);
  let current = managerId;
  while (current !== undefined) {
    if (seen.has(current)) return true;
    seen.add(current);
    const next = employees.find(({ id }) => id === current);
    current = next?.managerId;
  }
  return false;
}

/** 登録の前に確かめる。直すべきことを文の配列で返す */
export function employeeProblemsOf(
  employee: Employee,
  employees: readonly Employee[],
  workStyles: readonly WorkStyle[],
): string[] {
  const problems: string[] = [];
  const others = employees.filter(({ id }) => id !== employee.id);
  const exists = (id: EmployeeId) => others.some((other) => other.id === id);
  if (!idPattern.test(employee.id)) {
    problems.push("番号は英数字とハイフンで、20文字までにしてください。");
  }
  if (employee.name.trim() === "") problems.push("氏名を入れてください。");
  if (employee.roles.length === 0)
    problems.push("権限を1つ以上選んでください。");
  if (!isDate(employee.hireDate)) {
    problems.push("入社日は年-月-日で入れてください。");
  }
  if (employee.retireDate !== undefined) {
    if (!isDate(employee.retireDate)) {
      problems.push("退職日は年-月-日で入れてください。");
    } else if (employee.retireDate < employee.hireDate) {
      problems.push("退職日は入社日より後にしてください。");
    }
  }
  if (!workStyles.some(({ id }) => id === employee.workStyleId)) {
    problems.push("勤務形態を選んでください。");
  }
  if (employee.managerId !== undefined) {
    if (!exists(employee.managerId)) {
      problems.push(`上長の番号 ${employee.managerId} の人がいません。`);
    } else if (makesCycle(employee.id, employee.managerId, employees)) {
      problems.push("上長をたどると本人に戻ります。上長を見直してください。");
    }
  }
  if (employee.delegateId !== undefined && !exists(employee.delegateId)) {
    problems.push(`代理承認者の番号 ${employee.delegateId} の人がいません。`);
  }
  return problems;
}

function describe(employee: Employee | undefined) {
  if (!employee) return "";
  return [
    employee.name,
    employee.department,
    `上長 ${employee.managerId ?? "なし"}`,
    `代理 ${employee.delegateId ?? "なし"}`,
    employee.roles.map((role) => roleLabels[role]).join("・"),
    `勤務形態 ${employee.workStyleId}`,
    `入社 ${employee.hireDate}`,
    `退職 ${employee.retireDate ?? "なし"}`,
  ].join("、");
}

function checkAdminRole(
  actor: Employee,
  before: Employee | undefined,
  after: Employee,
  employees: readonly Employee[],
) {
  const wasAdmin = before?.roles.includes("admin") ?? false;
  const isAdmin = after.roles.includes("admin");
  if (wasAdmin !== isAdmin && !actor.roles.includes("admin")) {
    throw new EmployeeRuleError(
      "システム管理者の権限を変えられるのは、システム管理者だけです。",
    );
  }
  const adminsAfter = employees
    .map((e) => (e.id === after.id ? after : e))
    .filter((e) => e.roles.includes("admin") && e.retireDate === undefined);
  if (wasAdmin && adminsAfter.length === 0) {
    throw new EmployeeRuleError(
      "退職日の無いシステム管理者が1人もいなくなるので、変えられません。",
    );
  }
}

/** 従業員を登録するか、変える。監査ログに変更前と変更後を残す。要件 H-01、I-01 */
export function saveEmployee(
  dependencies: Dependencies,
  actor: Employee,
  employee: Employee,
) {
  saveEmployees(dependencies, actor, [employee]);
}

/** 複数の従業員を、まとめて確かめてから登録する。1人でも問題があれば1人も登録しない */
function saveEmployees(
  dependencies: Dependencies,
  actor: Employee,
  incoming: readonly Employee[],
) {
  if (!canManageEmployees(actor)) {
    throw new EmployeeRuleError(
      "従業員を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const { employees, workStyles } = dependencies.repositories;
  const current = employees.list();
  const ids = incoming.map(({ id }) => id);
  const duplicated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicated !== undefined) {
    throw new EmployeeRuleError(`番号 ${duplicated} が2回出てきます。`);
  }
  const merged = [
    ...current.filter(({ id }) => !ids.includes(id)),
    ...incoming,
  ];
  const problems = incoming.flatMap((employee) =>
    employeeProblemsOf(employee, merged, workStyles.list()).map(
      (problem) => `${employee.id}：${problem}`,
    ),
  );
  if (problems.length > 0) throw new EmployeeRuleError(problems.join("\n"));
  incoming.forEach((employee) => {
    const before = current.find(({ id }) => id === employee.id);
    checkAdminRole(actor, before, employee, merged);
  });
  incoming.forEach((employee) => {
    const before = current.find(({ id }) => id === employee.id);
    employees.save(employee);
    recordAudit(dependencies, {
      actorId: actor.id,
      action: before ? "employee.update" : "employee.create",
      targetId: employee.id,
      detail: employee.name,
      before: describe(before),
      after: describe(employee),
    });
  });
}

/** CSVの列。権限は「・」でなく「;」で区切る */
export const employeeColumns = [
  "番号",
  "氏名",
  "所属",
  "上長の番号",
  "代理承認者の番号",
  "権限",
  "勤務形態",
  "入社日",
  "退職日",
] as const;

const roleSeparator = ";";

function roleOf(text: string): Role | undefined {
  const value = text.trim();
  const byLabel = (Object.keys(roleLabels) as Role[]).find(
    (role) => roleLabels[role] === value,
  );
  if (byLabel) return byLabel;
  return (Object.values(Role) as string[]).includes(value)
    ? (value as Role)
    : undefined;
}

const optional = (value: string | undefined) => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? undefined : trimmed;
};

/** 従業員をCSVにする。そのまま読み込みのひな形に使える */
export function toEmployeeCsv(employees: readonly Employee[]) {
  return toCsv([
    [...employeeColumns],
    ...employees.map((e) => [
      e.id,
      e.name,
      e.department,
      e.managerId ?? "",
      e.delegateId ?? "",
      e.roles.map((role) => roleLabels[role]).join(roleSeparator),
      e.workStyleId,
      e.hireDate,
      e.retireDate ?? "",
    ]),
  ]);
}

/** CSVを読み、従業員の配列にする。読めない行は理由を返す */
export function parseEmployeeCsv(text: string): Employee[] {
  const [header, ...rows] = parseCsv(text);
  const expected = employeeColumns.join(",");
  if (header?.map((cell) => cell.trim()).join(",") !== expected) {
    throw new EmployeeRuleError(
      `1行目は「${expected}」にしてください。書き出したCSVをひな形に使えます。`,
    );
  }
  const problems: string[] = [];
  const employees = rows.map((cells, index): Employee => {
    const [
      id = "",
      name = "",
      department = "",
      managerId,
      delegateId,
      roleText = "",
      workStyleId = "",
      hireDate = "",
      retireDate,
    ] = cells;
    const roleNames = roleText
      .split(roleSeparator)
      .map((r) => r.trim())
      .filter((r) => r !== "");
    const roles = roleNames.map(roleOf);
    const unknown = roleNames.filter((_, i) => roles[i] === undefined);
    if (unknown.length > 0) {
      problems.push(
        `${index + 2}行目：権限「${unknown.join("、")}」はありません。`,
      );
    }
    return {
      id: id.trim(),
      name: name.trim(),
      department: department.trim(),
      managerId: optional(managerId),
      delegateId: optional(delegateId),
      roles: roles.filter((role) => role !== undefined),
      workStyleId: workStyleId.trim(),
      hireDate: hireDate.trim(),
      retireDate: optional(retireDate),
    };
  });
  if (problems.length > 0) throw new EmployeeRuleError(problems.join("\n"));
  if (employees.length === 0) {
    throw new EmployeeRuleError("2行目から従業員を書いてください。");
  }
  return employees;
}

/**
 * CSVで従業員を一括で登録する。要件 H-02
 * 番号がある人は変更、無い人は登録。1行でも問題があれば1人も登録しない
 * 暫定：パスワードはCSVに入れず、システム管理者がパスワードの画面で発行する
 */
export function importEmployees(
  dependencies: Dependencies,
  actor: Employee,
  csv: string,
) {
  const incoming = parseEmployeeCsv(csv);
  const existing = new Set(
    dependencies.repositories.employees.list().map(({ id }) => id),
  );
  saveEmployees(dependencies, actor, incoming);
  const updated = incoming.filter(({ id }) => existing.has(id)).length;
  return { created: incoming.length - updated, updated };
}
