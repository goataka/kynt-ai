/**
 * 開いていた欄が閉じた直後に、同じ所を続けて押しても、下に現れた物が押されないようにする（AC-K107、D-091 と同じ困りごと）
 *
 * 「閉じる」の下には、上の帯の「ログアウト」や、打刻、承認のボタンが来る。場所をずらすだけでは、画面の幅で変わる物をすべては避けられない
 * 受けないのは、閉じた時に押した所の近くだけ。指やマウスをほかの所へ動かせば、すぐに押せる
 */

/** 続けて押したとみなす、前に押した時からの長さ（ミリ秒）。続けて押す間は延びる。長いと、閉じてすぐ次を押したい人を待たせる */
const quiet = 1000;
/** 同じ所とみなす幅（ピクセル）。指で少しずれて押した時の分 */
const margin = 24;

let release: (() => void) | undefined;

export function ignoreRepeatedPress({
  clientX,
  clientY,
  detail,
}: Pick<MouseEvent, "clientX" | "clientY" | "detail">) {
  release?.();
  // キーボードで押した時は、場所が無い（detail が 0）。位置は開いたボタンへ戻るので、守りは要らない
  if (detail === 0) return;
  const isNear = (event: MouseEvent) =>
    Math.abs(event.clientX - clientX) <= margin &&
    Math.abs(event.clientY - clientY) <= margin;
  const onMove = (event: MouseEvent) => {
    if (!isNear(event)) release?.();
  };
  const onPress = (event: MouseEvent) => {
    // キーボードで押した時の click は、そのまま通す
    if (event.type === "click" && event.detail === 0) return;
    if (!isNear(event)) {
      release?.();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    restart();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(() => release?.(), quiet);
  };
  // 画面の部品より先に受けるため、いちばん外の窓で、降りていく時に受ける
  window.addEventListener("mousemove", onMove, { capture: true });
  window.addEventListener("mousedown", onPress, { capture: true });
  window.addEventListener("click", onPress, { capture: true });
  restart();
  release = () => {
    clearTimeout(timer);
    window.removeEventListener("mousemove", onMove, { capture: true });
    window.removeEventListener("mousedown", onPress, { capture: true });
    window.removeEventListener("click", onPress, { capture: true });
    release = undefined;
  };
}
