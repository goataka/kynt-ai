/**
 * 確かめの欄を開いた時の、キーボードの位置と画面の送り（不具合 D-091、AC-K104、AC-G27）
 *
 * 確かめのボタンは、欄を開くために押した所には決して来させない。来ると、続けて押しただけで、読まずに確かめてしまう。
 * 押した時刻では見分けない。急いで押す人も、ゆっくり続けて押す人もいるため
 */

/** 確かめのボタンに付ける印。どの確かめのボタンも、押した所を避ける */
export const proceedMark = { "data-proceed": "" } as const;

/** 押した所から、確かめのボタンを離す幅（ピクセル）。指で少しずれて押した時の分 */
const margin = 12;

type Point = Readonly<{ x: number; y: number }>;
let pressed: Point | undefined;
document.addEventListener(
  "click",
  (event) => {
    // キーボードで押した時は、場所が無い（detail が 0）
    pressed =
      event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined;
  },
  { capture: true },
);

/**
 * 押したボタンが消えた後に、キーボードと読み上げの位置だけを移す（AC-K32）
 * 指やマウスで押した時は、画面を動かさない。動くと、次に押すボタンが同じ所から外れ、画面の外へ出ることもある（D-097、AC-K44）
 * キーボードで押した時は、移した先が見えるように送る
 */
export function focusAfterPress(target: HTMLElement | null) {
  target?.focus({ preventScroll: pressed !== undefined });
}

/** 押した所に確かめのボタンが無くなる、いちばん小さい送りの量。初めから無ければ 0。range の中で外せなければ undefined */
export function shiftAway(
  point: Point,
  boxes: readonly Readonly<
    Record<"left" | "right" | "top" | "bottom", number>
  >[],
  range: Readonly<{ min: number; max: number }>,
): number | undefined {
  const near = boxes.filter(
    ({ left, right }) => point.x > left - margin && point.x < right + margin,
  );
  const isClear = (shift: number) =>
    near.every(
      ({ top, bottom }) =>
        point.y <= top - shift - margin || point.y >= bottom - shift + margin,
    );
  const shifts = near
    .flatMap(({ top, bottom }) => [
      top - margin - point.y,
      bottom + margin - point.y,
    ])
    .filter((shift) => shift >= range.min && shift <= range.max);
  return [0, ...shifts]
    .sort((a, b) => Math.abs(a) - Math.abs(b))
    .find((shift) => isClear(shift));
}

/**
 * 開いた確かめの欄に、キーボードの位置を移す。確かめのボタンが画面の外なら送り、押した所からは外す
 * 読んでから確かめる一覧のある欄は、キーボードの位置を欄そのものに置き、ボタンでなく一覧の初めを見せる。押したボタンが画面の下の端にあった時も、一覧が画面の外に隠れたままにしない（AC-G28）
 * ページが画面に収まるなど、送る先が足りない時は、ページの下に余白ができるまで高さを足してから送る
 * 返す関数は、欄を畳む時に呼ぶ。足した高さを外す
 */
export function focusInView(
  target: HTMLElement | null,
  proceed: HTMLElement | null,
): (() => void) | undefined {
  target?.focus({ preventScroll: true });
  if (!proceed) return undefined;
  const root = document.documentElement;
  // スマートフォンの幅では、下の端に画面の切り替えの帯がある
  const covered =
    Number.parseFloat(getComputedStyle(root).scrollPaddingBottom) || 0;
  // 読んでから確かめる欄か。欄の全部が見えていなければ、欄の初めを画面の上に出す
  const reading =
    target && target !== proceed && target.contains(proceed)
      ? target
      : undefined;
  const shown = reading ?? proceed;
  const { top, bottom } = shown.getBoundingClientRect();
  if (top < 0 || bottom > root.clientHeight - covered)
    shown.scrollIntoView?.({ block: reading ? "start" : "center" });
  if (!pressed) return undefined;
  const boxes = [...document.querySelectorAll("[data-proceed]")].map((button) =>
    button.getBoundingClientRect(),
  );
  const min = -window.scrollY;
  const max = root.scrollHeight - root.clientHeight - window.scrollY;
  const shift =
    // 読む欄は、上へ送り足すと一覧の初めが隠れるので、先に下へずらす
    (reading ? shiftAway(pressed, boxes, { min, max: 0 }) : undefined) ??
    shiftAway(pressed, boxes, { min, max }) ??
    // 下へは、高さを足せばいくらでも送れるので、必ず外せる
    shiftAway(pressed, boxes, { min, max: Number.POSITIVE_INFINITY }) ??
    0;
  const isShort = shift > max;
  if (isShort)
    root.style.minHeight = `${Math.ceil(root.clientHeight + window.scrollY + shift)}px`;
  if (shift !== 0) window.scrollBy({ top: shift, behavior: "instant" });
  return isShort ? () => root.style.removeProperty("min-height") : undefined;
}
