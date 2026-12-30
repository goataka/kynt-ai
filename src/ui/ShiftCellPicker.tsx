import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type { Employee } from "../domain/employee";
import type { ShiftPattern } from "../domain/work-style";
import { shiftBandOf, type ShiftTeamDay } from "../usecases/shift-team";

type Props = Readonly<{
  employee: Employee;
  day: ShiftTeamDay;
  /** 例：12/18（金） */
  dayLabel: string;
  patterns: readonly ShiftPattern[];
  /** 勤務パターンを変えられない理由。待機だけは変えられる */
  fixed: string | undefined;
  /** 押したセル。欄をこの近くに出す */
  anchor: HTMLElement;
  onPick: (patternId: string) => void;
  onOnCall: (onCall: boolean) => void;
  onClose: () => void;
}>;

/** 表の枠に切られないよう、いちばん上の層に出せるか。出せない古いブラウザでは、置き場だけで重ねる */
const hasPopover = "showPopover" in HTMLElement.prototype;

/** 欄とセルの間と、欄と画面の端の間（ピクセル） */
const gap = 8;

/**
 * 全員の表のセルを押した時に開く、勤務パターンを選ぶ欄。AC-B45
 * 選ぶと閉じる。選ぶだけでは保存しない。欄の外を押すか Esc でも閉じる
 * スマートフォンでは、画面の下から出す
 */
export function ShiftCellPicker({
  employee,
  day,
  dayLabel,
  patterns,
  fixed,
  anchor,
  onPick,
  onOnCall,
  onClose,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (hasPopover) element.showPopover();
    const cell = anchor.getBoundingClientRect();
    const { width, height } = element.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const below = cell.bottom + gap;
    const top =
      below + height <= clientHeight - gap ? below : cell.top - gap - height;
    const place = (value: number, max: number) =>
      `${Math.round(Math.max(gap, Math.min(value, max)))}px`;
    element.style.setProperty(
      "--picker-left",
      place(cell.left, clientWidth - width - gap),
    );
    element.style.setProperty(
      "--picker-top",
      place(top, clientHeight - height - gap),
    );
    // スマートフォンの幅では、欄が画面の下を覆う。押したセルが見える所まで画面を送る
    const covered = cell.bottom + gap - element.getBoundingClientRect().top;
    if (covered > 0 && element.getBoundingClientRect().left <= 0)
      window.scrollBy?.({ top: covered, behavior: "instant" });
    (
      element.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      element.querySelector<HTMLElement>("button, input")
    )?.focus({ preventScroll: true });
  }, [anchor]);
  // 欄の外を押した時と、画面を送った時に閉じる。欄はセルに付いて動かないため
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onPress = (event: Event) => {
      if (event.target instanceof Node && box.current?.contains(event.target))
        return;
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, []);
  const current = day.pattern?.id ?? "";
  return (
    <div
      ref={box}
      popover={hasPopover ? "manual" : undefined}
      role="dialog"
      aria-labelledby={titleId}
      className="shift-picker"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const items = [
          ...event.currentTarget.querySelectorAll<HTMLElement>("button, input"),
        ];
        const index = items.findIndex(
          (item) => item === document.activeElement,
        );
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(index + step + items.length) % items.length]?.focus();
        event.preventDefault();
      }}
    >
      <p id={titleId} className="shift-picker-title">
        {employee.name}　{dayLabel}
      </p>
      {fixed !== undefined ? (
        <p className="hint">{fixed}</p>
      ) : (
        <div className="shift-picker-choices">
          {patterns.map((pattern) => (
            <button
              key={pattern.id}
              type="button"
              aria-pressed={pattern.id === current}
              onClick={() => onPick(pattern.id)}
            >
              <span className="shift-chip" data-band={shiftBandOf(pattern)}>
                {pattern.name}
              </span>
              {pattern.startTime}から{pattern.endTime}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={current === ""}
            onClick={() => onPick("")}
          >
            なし
          </button>
        </div>
      )}
      <label>
        <input
          type="checkbox"
          checked={day.onCall}
          onChange={(event) => onOnCall(event.target.checked)}
        />
        オンコールの待機
      </label>
      <button type="button" className="shift-picker-close" onClick={onClose}>
        閉じる
      </button>
    </div>
  );
}
