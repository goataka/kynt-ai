// 機能の優先順位の表で、点の足し算、順位の並び、候補の番号の使い回しを確かめる
// リリース情報のページの「次に入るかもしれない機能」が、表の候補と同じ文で、もう作ったものが残っていないかも見る
// 使い方：node scripts/check-feature-priority.mjs
// 根拠：順位と番号の食い違いで差し戻しになった #363、#373、#541 と、ページに作った機能が残った #478（docs/references/rework-causes.md）
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const path = "docs/requirements/feature-priority.md";
export const releasesPage = "public/about/releases/index.html";

/** 軸の重み。文書の「評価の軸と点」の表と同じ */
export const weights = {
  法令: 3,
  広さ: 3,
  人数: 2,
  重さ: 2,
  頻度: 1,
  手間: 1,
  選ばれる理由: 2,
};
/** 表にどれも列がある時だけ、合計を計算できる */
const basicAxes = ["法令", "人数", "重さ", "頻度", "手間"];

/** 候補の表。上の見出し（大きい順に全部）、行の番号、列の名前ごとの値を持つ */
export function candidateTables(markdown) {
  const tables = [];
  let headings = [];
  let table;
  markdown.split("\n").forEach((line, index) => {
    const [, marks, text] = /^(#+) (.*)$/.exec(line) ?? [];
    // 同じ大きさか小さい見出しを外して足す。小見出しの下の表も、上の節の表と分かるようにする
    if (marks) {
      headings = headings.filter(({ level }) => level < marks.length);
      headings.push({ level: marks.length, text });
    }
    if (!line.startsWith("|")) {
      table = undefined;
      return;
    }
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (table === undefined) {
      table = {
        headings: headings.map(({ text }) => text),
        columns: cells,
        rows: [],
      };
      if (cells.includes("要件") && cells.includes("合計")) tables.push(table);
      return;
    }
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) return;
    table.rows.push({
      line: index + 1,
      ...Object.fromEntries(table.columns.map((name, i) => [name, cells[i]])),
    });
  });
  return tables;
}

const sourcesOf = (row) => {
  const text = row["出した会社や視点"] ?? "-";
  return text === "-" ? 0 : text.split("、").length;
};
/** 「同点の時」の決まりの順。番号の順は、表の書き方が分かれるので見ない */
const rankKeys = [
  (row) => Number(row["合計"]),
  (row) => Number(row["法令"]),
  (row) => Number(row["広さ"] ?? 0),
  (row) => Number(row["人数"]),
  sourcesOf,
  (row) => Number(row["手間"]),
];
const comesFirst = (a, b) => {
  for (const key of rankKeys) if (key(a) !== key(b)) return key(a) > key(b);
  return true;
};

export function priorityProblems(markdown) {
  const problems = [];
  const added = new Map();
  const tables = candidateTables(markdown);
  // 並びを見るのは、今使っている（最後の）順位の表だけ。前の版の後の表は、その時の記録として残す
  const isScored = ({ columns }) =>
    basicAxes.every((axis) => columns.includes(axis));
  const current = tables.findLast(
    (table) => table.columns.includes("順位") && isScored(table),
  );
  for (const table of tables) {
    const { headings, columns, rows } = table;
    const addedIn = headings.find((text) => /足した候補$/.test(text));
    const scored = isScored(table);
    rows.forEach((row, i) => {
      const at = `${path}:${row.line} ${row["要件"]}`;
      if (scored) {
        const total = Object.entries(weights).reduce(
          (sum, [axis, weight]) => sum + Number(row[axis] ?? 0) * weight,
          0,
        );
        if (total !== Number(row["合計"]))
          problems.push(
            `${at}：合計が${row["合計"]}ですが、軸の点から計算すると${total}です`,
          );
      }
      if (scored && table === current) {
        if (Number(row["順位"]) !== i + 1)
          problems.push(
            `${at}：順位が${row["順位"]}ですが、上から${i + 1}番目です`,
          );
        const next = rows[i + 1];
        if (next && !comesFirst(row, next))
          problems.push(
            `${at}：同点の時の決まりでは、次の行の ${next["要件"]} が先です`,
          );
      }
      // 新しい候補を足す節では、番号は1つの候補だけに使う
      if (addedIn) {
        const first = added.get(row["要件"]);
        if (first)
          problems.push(
            `${at}：番号が「${first.heading}」の「${first.name}」に使われています`,
          );
        else added.set(row["要件"], { heading: addedIn, name: row["内容"] });
      }
    });
  }
  return problems;
}

/** ページの「次に入るかもしれない機能」。候補の番号は li の data-candidate に書く */
export function nextFeatureProblems(html, markdown) {
  const section = /<h2 id="next-heading">[\s\S]*?<\/ul>/.exec(html)?.[0];
  if (section === undefined)
    return [`${releasesPage}：「次に入るかもしれない機能」の一覧が無い`];
  const rows = candidateTables(markdown).flatMap((table) => table.rows);
  const plain = (text) => text.replace(/\s+/g, "");
  return [...section.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].flatMap(
    ([, attributes, text]) => {
      const id = /data-candidate="([^"]+)"/.exec(attributes)?.[1];
      const at = `${releasesPage} 「${text.replace(/\s+/g, " ").trim()}」`;
      if (id === undefined)
        return [`${at}：候補の番号（data-candidate）が無い`];
      const found = rows.filter((row) => row["要件"] === id);
      if (found.length === 0) return [`${at}：${id} は ${path} に無い`];
      const problems = [];
      if (!found.some((row) => plain(row["内容"]) === plain(text)))
        problems.push(`${at}：${id} の内容と文が違う`);
      const state = found.findLast((row) => row["状態"])?.["状態"] ?? "";
      if (/^(作った|済み|作らない|要らない)|で対応/.test(state))
        problems.push(`${at}：${id} の状態は「${state}」なので外す`);
      return problems;
    },
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const markdown = readFileSync(path, "utf8");
  const problems = [
    ...priorityProblems(markdown),
    ...nextFeatureProblems(readFileSync(releasesPage, "utf8"), markdown),
  ];
  if (problems.length > 0) {
    console.error(
      `機能の優先順位の食い違い：\n${problems.map((p) => `- ${p}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log("機能の優先順位の点、順位、番号は合っています");
}
