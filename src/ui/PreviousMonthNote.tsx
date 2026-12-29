import { monthLabelOf } from "./MonthPicker";

type Props = Readonly<{
  /** YYYY-MM */
  month: string;
  /** 月の名前に続ける文。「の勤務表は、まだ確定していません。」など */
  text: string;
  onOpen: (month: string) => void;
}>;

/**
 * 今月を開いている時に、先月が残っていることを知らせ、その月へ進めるボタン。AC-K93
 * 押すとこの知らせは消えるので、キーボードと読み上げの位置を画面の見出しへ移す
 */
export function PreviousMonthNote({ month, text, onOpen }: Props) {
  return (
    <p role="note" className="previous-month">
      <span>{`${monthLabelOf(month)}${text}`}</span>
      <button
        type="button"
        className="secondary"
        onClick={(event) => {
          const heading = event.currentTarget
            .closest("section")
            ?.querySelector<HTMLElement>("h2");
          onOpen(month);
          if (!heading) return;
          heading.tabIndex = -1;
          heading.focus();
        }}
      >
        {`${monthLabelOf(month)}を開く`}
      </button>
    </p>
  );
}
