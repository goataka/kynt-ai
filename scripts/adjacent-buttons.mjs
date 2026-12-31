// 画面のコードで、続けて置いた2つのボタンが、間を空ける並びの部品に入っているかを見る（AC-K98、D-087）
// 続けて置いただけのボタンは、すき間無くくっつくか、折り返した時にずれる。押した後にだけ出る欄も、コードなら漏れなく見られる
import { parseSync } from "vite";

/** 間を空ける決まり（gap）のある並びの部品。src/ui/styles.css */
export const rowClasses = [
  "buttons",
  "punch-buttons",
  "day-actions",
  "month-steps",
  "tab-group",
  "sub-tabs",
  "stage-filter",
  "shift-picker-choices",
];

const childrenOf = (node) =>
  Object.entries(node)
    .filter(([key]) => key !== "parent")
    .flatMap(([, value]) => value)
    .filter((child) => child && typeof child.type === "string");

const tagOf = (node) =>
  node.type === "JSXElement" ? node.openingElement.name.name : undefined;

/*
 * 描かれるものを、4つの印で表す。式の結果は決められないので、ありうるものをすべて数える
 * - first、last：頭、終わりにボタンが来ることがある
 * - empty：何も描かないことがある（条件が合わない時など）。その時は、前後のボタンが隣り合う
 * - loose：その中で、ボタンが続くことがある
 */
const nothing = { first: false, last: false, empty: true, loose: false };
const button = { first: true, last: true, empty: false, loose: false };
const other = { ...nothing, empty: false };

/** 続けて描く */
const follow = (a, b) => ({
  first: a.first || (a.empty && b.first),
  last: b.last || (b.empty && a.last),
  empty: a.empty && b.empty,
  loose: a.loose || b.loose || (a.last && b.first),
});

/** どちらかを描く */
const either = (a, b) => ({
  first: a.first || b.first,
  last: a.last || b.last,
  empty: a.empty || b.empty,
  loose: a.loose || b.loose,
});

const inOrder = (nodes, blanks) =>
  nodes.map((node) => drawn(node, blanks)).reduce(follow, nothing);

/** 関数が返すもの。中の別の関数の return は見ない */
function returned(fn, blanks) {
  if (fn.body.type !== "BlockStatement") return drawn(fn.body, blanks);
  const found = [];
  const visit = (node) => {
    if (node.type === "ReturnStatement")
      found.push(drawn(node.argument, blanks));
    else if (!/Function/.test(node.type)) childrenOf(node).forEach(visit);
  };
  visit(fn.body);
  return found.length > 0 ? found.reduce(either) : nothing;
}

/** 部品か式から描かれるもの。blanks は、何も描かないことがある自分たちの部品の名前 */
function drawn(node, blanks) {
  switch (node?.type) {
    case undefined:
    case "JSXEmptyExpression":
      return nothing;
    case "JSXText":
    case "Literal":
      // 空白（&nbsp; も含む）だけでは、ボタンの間は空かない。null、true、false は何も描かない
      return typeof (node.value ?? false) === "boolean" ||
        String(node.value).replaceAll("&nbsp;", "").trim() === ""
        ? nothing
        : other;
    case "Identifier":
      return node.name === "undefined" ? nothing : other;
    case "JSXExpressionContainer":
    case "ParenthesizedExpression":
      return drawn(node.expression, blanks);
    case "LogicalExpression":
      return node.operator === "&&"
        ? either(nothing, drawn(node.right, blanks))
        : either(drawn(node.left, blanks), drawn(node.right, blanks));
    case "ConditionalExpression":
      return either(
        drawn(node.consequent, blanks),
        drawn(node.alternate, blanks),
      );
    case "JSXFragment":
      return inOrder(node.children, blanks);
    case "ArrayExpression":
      return inOrder(node.elements, blanks);
    case "CallExpression": {
      // 一覧から繰り返し描くもの（xs.map((x) => …)）と、その場で動かす関数（(() => …)()）
      const repeats = /^(map|flatMap)$/.test(node.callee.property?.name ?? "");
      const callee =
        node.callee.type === "ParenthesizedExpression"
          ? node.callee.expression
          : node.callee;
      const fn = repeats ? node.arguments[0] : callee;
      if (!/Function/.test(fn?.type ?? "")) return other;
      const once = returned(fn, blanks);
      return repeats ? either(nothing, follow(once, once)) : once;
    }
    case "JSXElement": {
      const tag = tagOf(node) ?? "";
      if (/^button$|Button$/.test(tag)) return button;
      return blanks.has(tag) ? { ...other, empty: true } : other;
    }
    default:
      return other;
  }
}

function parsed(file, source) {
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
  return program;
}

/** 何も描かないことがある部品（return null のある関数）の名前 */
export function blankComponents(file, source) {
  return parsed(file, source)
    .body.map((node) => node.declaration ?? node)
    .filter(
      (node) =>
        node.type === "FunctionDeclaration" &&
        /^[A-Z]/.test(node.id.name) &&
        returned(node, new Set()).empty,
    )
    .map((node) => node.id.name);
}

/** 並びの部品の外で、ボタンが続けて置かれた所の行の番号 */
export function looseButtons(file, source, blanks = new Set()) {
  const found = [];
  const visit = (node, inRow, inParent) => {
    let row = inRow;
    if (node.type === "JSXElement") {
      const name = node.openingElement.attributes.find(
        (attribute) => attribute.name?.name === "className",
      )?.value?.value;
      row =
        typeof name === "string" &&
        name.split(/\s+/).some((c) => rowClasses.includes(c));
    }
    const isParent = node.type === "JSXElement" && !row;
    // 部品がじかに返す断片は、置く側が並びの部品とは限らないので、それだけで見る
    const isLoneFragment = node.type === "JSXFragment" && !row && !inParent;
    if ((isParent || isLoneFragment) && inOrder(node.children, blanks).loose)
      found.push(source.slice(0, node.start).split("\n").length);
    for (const child of childrenOf(node))
      visit(child, row, node.type === "JSXElement" || inParent);
  };
  visit(parsed(file, source), false, false);
  return found;
}
