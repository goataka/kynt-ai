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
];

const tagOf = (node) =>
  node.type === "JSXElement" ? node.openingElement.name.name : undefined;

/** 描かれる子だけにする。空白とコメントは除く */
const shown = (children) =>
  children.filter(
    (child) =>
      !(child.type === "JSXText" && child.value.trim() === "") &&
      !(
        child.type === "JSXExpressionContainer" &&
        child.expression.type === "JSXEmptyExpression"
      ),
  );

/** 式から描かれるもの。条件で分かれる時は、どちらもありうるものとして全部を返す */
function outcomes(node) {
  switch (node?.type) {
    case "JSXExpressionContainer":
    case "ParenthesizedExpression":
      return outcomes(node.expression);
    case "LogicalExpression":
      return outcomes(node.right);
    case "ConditionalExpression":
      return [...outcomes(node.consequent), ...outcomes(node.alternate)];
    default:
      return node ? [node] : [];
  }
}

/** 一覧から繰り返し描くボタン（months.map((m) => <button>…)）か */
const repeatsButton = (node) => {
  const call = node.type === "JSXExpressionContainer" ? node.expression : node;
  const made = call.arguments?.[0]?.body;
  return (
    call.type === "CallExpression" &&
    call.callee.property?.name === "map" &&
    made !== undefined &&
    /^button$|Button$/.test(
      tagOf(made.type === "ParenthesizedExpression" ? made.expression : made) ??
        "",
    )
  );
};

/** 端（side が 0 なら頭、-1 なら終わり）にボタンが来ることがあるか */
const buttonAt = (node, side) =>
  outcomes(node).some((outcome) =>
    outcome.type === "JSXFragment"
      ? buttonAt(shown(outcome.children).at(side), side)
      : /^button$|Button$/.test(tagOf(outcome) ?? ""),
  );

/** 並びの部品の外で、ボタンが続けて置かれた所の行の番号 */
export function looseButtons(file, source) {
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
  const found = [];
  const visit = (node, inRow) => {
    let row = inRow;
    if (node.type === "JSXElement") {
      const name = node.openingElement.attributes.find(
        (attribute) => attribute.name?.name === "className",
      )?.value?.value;
      row =
        typeof name === "string" &&
        name.split(/\s+/).some((c) => rowClasses.includes(c));
    }
    if (
      !row &&
      (node.type === "JSXElement" || node.type === "JSXFragment") &&
      shown(node.children).some(
        (child, index, all) =>
          repeatsButton(child) ||
          (index > 0 && buttonAt(all[index - 1], -1) && buttonAt(child, 0)),
      )
    )
      found.push(source.slice(0, node.start).split("\n").length);
    for (const [key, value] of Object.entries(node)) {
      if (key === "parent") continue;
      for (const child of [value].flat())
        if (child && typeof child.type === "string") visit(child, row);
    }
  };
  visit(program, false);
  return found;
}
