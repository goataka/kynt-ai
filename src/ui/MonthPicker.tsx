import { addMonthsTo } from "../domain/overtime-agreement";

type Props = Readonly<{
  /** 欄の名前。「月」か「対象月」 */
  label: string;
  /** YYYY-MM */
  value: string;
  onChange: (month: string) => void;
}>;

/** 「2026年12月」のように、ブラウザの言葉の設定によらず日本語で出す */
export function monthLabelOf(month: string) {
  const [year, number] = month.split("-");
  return `${year}年${Number(number)}月`;
}

/**
 * 月を選ぶ欄。前の月と次の月のボタンで1か月ずつ動かせる
 * 月の欄はブラウザの言葉の設定で「December 2026」のように出ることがあるので、横に日本語の月も出す
 */
export function MonthPicker({ label, value, onChange }: Props) {
  return (
    <div className="month-picker">
      <label>
        {label}
        <input
          type="month"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <div className="month-steps" role="group" aria-label="前後の月に動かす">
        <button
          type="button"
          className="secondary"
          disabled={value === ""}
          onClick={() => onChange(addMonthsTo(value, -1))}
        >
          <span aria-hidden="true">‹</span>
          <span className="month-step-text">前の月</span>
        </button>
        <span className="month-current" aria-live="polite">
          {value === "" ? "" : monthLabelOf(value)}
        </span>
        <button
          type="button"
          className="secondary"
          disabled={value === ""}
          onClick={() => onChange(addMonthsTo(value, 1))}
        >
          <span className="month-step-text">次の月</span>
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  );
}
