import { useEffect } from "react";

/** この間に同じ所をもう一度押したら、続けて押したものとみなす。多くの OS のダブルクリックの間と同じ */
export const doublePressMs = 500;
/** 指やマウスのぶれとして許す幅 */
const samePlacePx = 10;

/**
 * 続けて押した時に、2回目から後が、動いてきた別のボタンに当たるのを防ぐ
 * 承認して消えたカードの所へ次の人のカードが来ると、2回目がその人の承認になってしまう（#669 のレビュー、AC-K104）
 * 画面が動いて別のボタンが来うるのは承認だけではないので、画面ごとではなく、ここで1か所にまとめて防ぐ
 * キーボードと読み上げの操作は、位置を持たず、押した物が動かないので見ない
 */
export function useDoublePressGuard() {
  useEffect(() => {
    let last: { button: Element; x: number; y: number; at: number } | undefined;
    const guard = (event: MouseEvent) => {
      const button =
        event.target instanceof Element
          ? event.target.closest("button")
          : undefined;
      // detail が0の時は、キーボードなどで押した
      if (!button || event.detail === 0) return;
      const { clientX: x, clientY: y, timeStamp: at } = event;
      if (
        last !== undefined &&
        last.button !== button &&
        at - last.at < doublePressMs &&
        Math.hypot(x - last.x, y - last.y) < samePlacePx
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        // 続けて押している間は、止め続ける。3回目や4回目が、1回目から時間がたったことで通らないように
        last = { ...last, at };
        return;
      }
      last = { button, x, y, at };
    };
    // 間に、ファイルを選ぶ、文字を入れるなどの別の操作をしたら、続けて押したものではない
    const forget = () => {
      last = undefined;
    };
    document.addEventListener("click", guard, true);
    document.addEventListener("input", forget, true);
    document.addEventListener("change", forget, true);
    return () => {
      document.removeEventListener("click", guard, true);
      document.removeEventListener("input", forget, true);
      document.removeEventListener("change", forget, true);
    };
  }, []);
}
