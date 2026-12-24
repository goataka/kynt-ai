// 試しのデータで、機能を画面で試せるかを確かめる。従業員の項目、勤務形態の種類、申請の種類のどれかが試しのデータに無いと落とす
// 使い方：node scripts/check-test-data.mjs
// 根拠：オーナーの依頼（2026-12-24 12:31）「変形労働制の社員がいないなど、デモデータをもうちょっと広く機能が分かるように揃えてください。」
// 機能を足した時に、試しのデータの追加が漏れないようにする。使わない理由がある項目だけ、下の一覧に理由を書いて外す
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const employeePath = "src/domain/employee.ts";
export const workStylePath = "src/domain/work-style.ts";
export const requestPath = "src/domain/request.ts";
export const dataPath = "src/demo/test-data.json";

/** 試しのデータに入れなくてよい項目と、その理由 */
export const exemptions = {
  "employee.disasterRecoveryPeriods":
    "建設の事業の災害の復旧と復興の業務だけに使う。試しの会社は商事で、建設の事業が無い",
  "employee.attendanceRates":
    "出勤率が8割に届かない人の年休の付与だけに使う。試しのデータは、付与の日が12月より前で、届かない人もいない",
  "workStyle.variableYearly": "次のPRで、1年単位の変形の人を足す",
};

/** 型の定義の中の、項目の名前 */
export function fieldsOf(source, typeName) {
  const start = source.indexOf(`export type ${typeName} = Readonly<{`);
  if (start < 0) return [];
  const body = source.slice(start, source.indexOf("}>;", start));
  return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
}

/** const の表の値（kind: "kind" の右の文字） */
export function constValuesOf(source, constName) {
  const start = source.indexOf(`export const ${constName} = {`);
  if (start < 0) return [];
  const body = source.slice(start, source.indexOf("} as const", start));
  return [...body.matchAll(/^ {2}\w+: "(\w+)",/gm)].map((m) => m[1]);
}

/** 試しのデータに無く、外す理由も無いもの */
export function missingOf(
  { employeeFields, workStyleKinds, requestKinds },
  data,
) {
  const { employees, workStyles, requests } = data.collections;
  const used = new Set(employees.flatMap((e) => Object.keys(e)));
  const styleKinds = new Set(workStyles.map((w) => w.kind));
  const kinds = new Set(requests.map((r) => r.kind));
  return [
    ...employeeFields.filter((f) => !used.has(f)).map((f) => `employee.${f}`),
    ...workStyleKinds
      .filter((k) => !styleKinds.has(k))
      .map((k) => `workStyle.${k}`),
    ...requestKinds.filter((k) => !kinds.has(k)).map((k) => `request.${k}`),
  ].filter((key) => !(key in exemptions));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lists = {
    employeeFields: fieldsOf(readFileSync(employeePath, "utf8"), "Employee"),
    workStyleKinds: constValuesOf(
      readFileSync(workStylePath, "utf8"),
      "WorkStyleKind",
    ),
    requestKinds: constValuesOf(
      readFileSync(requestPath, "utf8"),
      "RequestKind",
    ),
  };
  // 型の書き方が変わって読めなくなった時に、確かめずに通さない
  for (const [name, list] of Object.entries(lists)) {
    if (list.length === 0) {
      console.error(
        `${name} を読めませんでした。scripts/check-test-data.mjs を直してください`,
      );
      process.exit(1);
    }
  }
  const missing = missingOf(lists, JSON.parse(readFileSync(dataPath, "utf8")));
  if (missing.length > 0) {
    console.error(
      "試しのデータに無く、画面で試せない項目があります。scripts/generate-test-data.mjs で、どれかの人に入れてください",
    );
    for (const key of missing) console.error(`- ${key}`);
    console.error(
      "入れない理由がある時は、scripts/check-test-data.mjs の exemptions に理由を書いてください",
    );
    process.exit(1);
  }
  console.log(
    "試しのデータで、従業員の項目、勤務形態の種類、申請の種類をすべて試せます",
  );
}
