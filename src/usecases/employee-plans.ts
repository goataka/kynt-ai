import { absenceKindLabels } from "../domain/absence";
import { toBusinessDate } from "../domain/business-date";
import { hasRetiredBy, type Employee } from "../domain/employee";
import { isContractNoticeDue } from "../domain/fixed-term-contract";
import type { Dependencies } from "./dependencies";

/** これから変わることと、人事・労務がすることの1つ。date は起きる日。日の無いものは今すぐのこと */
export type EmployeePlan = Readonly<{
  text: string;
  date?: string;
  /** 人事・労務がすることがある。注意の色で出し、先に並べる */
  needsAction?: boolean;
}>;

/**
 * その人の予定と期限。1人ずつ開かなくても、異動、契約の満了、休業、退職などが分かるようにする。AC-H22
 * 済んだことは入れない。退職した人は無い
 */
export function employeePlansOf(
  dependencies: Dependencies,
  employee: Employee,
  today = toBusinessDate(dependencies.now()),
): EmployeePlan[] {
  if (hasRetiredBy(employee, today)) return [];
  const { credentials, workStyles } = dependencies.repositories;
  const styleName = (id: string) =>
    workStyles.list().find((style) => style.id === id)?.name ?? "未設定";
  const { transfer, fixedTermContract: contract } = employee;
  const plans: EmployeePlan[] = [
    ...(credentials.find(employee.id) === undefined
      ? [{ text: "パスワードが未発行", needsAction: true }]
      : []),
    ...(contract
      ? [
          {
            text:
              contract.until < today
                ? `契約が${contract.until}に満了`
                : `契約は${contract.until}まで`,
            date: contract.until,
            // 知らせの出る60日前からと、満了を過ぎたまま直していない時
            needsAction:
              contract.until < today || isContractNoticeDue(contract, today),
          },
        ]
      : []),
    ...(today < employee.hireDate
      ? [{ text: `${employee.hireDate}に入社`, date: employee.hireDate }]
      : []),
    ...(transfer && today < transfer.effectiveDate
      ? [
          {
            text: `${transfer.effectiveDate}から${transfer.department}へ異動`,
            date: transfer.effectiveDate,
          },
        ]
      : []),
    ...(employee.workStyleChanges ?? [])
      .filter(({ from }) => today < from)
      .map(({ from, workStyleId }) => ({
        text: `${from}から${styleName(workStyleId)}`,
        date: from,
      })),
    ...(employee.absencePeriods ?? [])
      .filter(({ until }) => until === undefined || today <= until)
      .map(({ kind, from, until }) => {
        const label = absenceKindLabels[kind];
        const end = until === undefined ? "" : `（${until}まで）`;
        return today < from
          ? { text: `${from}から${label}${end}`, date: from }
          : {
              text: `${label}中${end}`,
              ...(until === undefined ? {} : { date: until }),
            };
      }),
    ...(employee.adultDate !== undefined && today < employee.adultDate
      ? [{ text: `${employee.adultDate}に18歳`, date: employee.adultDate }]
      : []),
    ...(employee.retireDate !== undefined
      ? [{ text: `${employee.retireDate}に退職`, date: employee.retireDate }]
      : []),
  ];
  return plans.toSorted(
    (a, b) =>
      Number(b.needsAction ?? false) - Number(a.needsAction ?? false) ||
      (a.date ?? "").localeCompare(b.date ?? ""),
  );
}
