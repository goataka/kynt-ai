import { isDateText, toBusinessDate } from "../domain/business-date";
import { isEmployedOn, type Employee } from "../domain/employee";
import {
  healthMeasureKindLabels,
  isHealthMeasureKind,
  maxHealthMeasureDetailLength,
  type HealthMeasureRecord,
} from "../domain/health-measure";
import { WorkStyleKind } from "../domain/work-style";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { withField } from "./input-field";
import { workStyleOf } from "./timesheet";

/**
 * 裁量労働の人の健康・福祉確保措置を行った記録。要件 C-13、受け入れ基準 AC-C40、対応表 L-63
 * 利用者：措置をいつ誰に行ったかを表計算で残している人事・労務。健康の情報に近いので、人事・労務だけが記録し、見る
 */
export class HealthMeasureRuleError extends Error {}

const isHr = (employee: Employee) => employee.roles.includes("hr");

export const canRecordHealthMeasures = isHr;

/** その日に裁量労働の人。措置の記録の相手。勤務形態はその日のもの */
export function discretionaryEmployeesOn(
  dependencies: Dependencies,
  date: string,
): Employee[] {
  return dependencies.repositories.employees
    .list()
    .filter(
      (employee) =>
        isEmployedOn(employee, date) &&
        workStyleOf(dependencies, employee, date).kind ===
          WorkStyleKind.discretionary,
    )
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

export type HealthMeasureInput = Readonly<{
  employeeId: string;
  date: string;
  kind: string;
  detail?: string | undefined;
}>;

/** 措置を行ったことを記録する。人事・労務だけができる。監査ログには人、日、種類を残し、補足は残さない */
export function recordHealthMeasure(
  dependencies: Dependencies,
  given: Employee,
  input: HealthMeasureInput,
): HealthMeasureRecord {
  const actor = actorOf(dependencies, given.id, "健康・福祉確保措置を記録");
  if (!isHr(actor)) {
    throw new HealthMeasureRuleError(
      "健康・福祉確保措置を記録できるのは、人事・労務です。",
    );
  }
  const today = toBusinessDate(dependencies.now());
  if (!isDateText(input.date)) {
    throw withField(
      new HealthMeasureRuleError("措置を行った日を入れてください。"),
      "date",
    );
  }
  if (input.date > today) {
    throw withField(
      new HealthMeasureRuleError(
        "措置を行った日は、今日までの日にしてください。行う予定は記録しません。",
      ),
      "date",
    );
  }
  if (!isHealthMeasureKind(input.kind)) {
    throw withField(
      new HealthMeasureRuleError("措置の種類を選んでください。"),
      "kind",
    );
  }
  const employee = discretionaryEmployeesOn(dependencies, input.date).find(
    ({ id }) => id === input.employeeId,
  );
  if (!employee) {
    throw withField(
      new HealthMeasureRuleError(
        `${input.date}に裁量労働の人を選んでください。健康・福祉確保措置の記録は、裁量労働の人のものです。`,
      ),
      "employeeId",
    );
  }
  const detail = input.detail?.trim() || undefined;
  if (detail !== undefined && detail.length > maxHealthMeasureDetailLength) {
    throw withField(
      new HealthMeasureRuleError(
        `補足は${maxHealthMeasureDetailLength}文字までにしてください。`,
      ),
      "detail",
    );
  }
  if (detail !== undefined && /[\r\n]/.test(detail)) {
    throw withField(
      new HealthMeasureRuleError("補足は1行で書いてください。"),
      "detail",
    );
  }
  // 続けて押したり、記録したか分からずに押し直したりした分を、別の記録にしない（不具合 D-106、AC-C45）
  const twice = dependencies.repositories.healthMeasures
    .list()
    .some(
      (r) =>
        r.employeeId === employee.id &&
        r.date === input.date &&
        r.kind === input.kind &&
        (detail === undefined || r.detail === detail),
    );
  if (twice) {
    throw new HealthMeasureRuleError(
      `${input.date}の${healthMeasureKindLabels[input.kind]}は、もう記録してあります。別の措置なら、違いが分かる補足を書いてください。`,
    );
  }
  const record: HealthMeasureRecord = {
    id: dependencies.createId(),
    employeeId: employee.id,
    date: input.date,
    kind: input.kind,
    detail,
    recordedById: actor.id,
    recordedOn: today,
  };
  dependencies.repositories.healthMeasures.save(record);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "healthMeasure.record",
    targetId: employee.id,
    detail: `${input.date}：${healthMeasureKindLabels[input.kind]}`,
  });
  return record;
}

/** 見られる記録。人事・労務だけが全員の分を見る。ほかの人には出さない。新しい日から */
export function healthMeasuresFor(
  dependencies: Dependencies,
  viewer: Employee,
): HealthMeasureRecord[] {
  if (!isHr(viewer)) return [];
  return dependencies.repositories.healthMeasures
    .list()
    .toSorted(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        a.employeeId.localeCompare(b.employeeId),
    );
}
