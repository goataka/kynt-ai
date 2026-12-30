type Props<T extends string> = Readonly<{
  /** 切り替えの名前。読み上げで、画面の切り替えの帯と区別する */
  label: string;
  tabs: Readonly<Record<T, string>>;
  value: T;
  onChange: (tab: T) => void;
}>;

/**
 * 1つの画面の中の切り替え。毎日使う表と、たまにしか使わない設定を分け、表を上から見せる
 * 画面の切り替え（左の帯と下の帯）と同じく、今の所は aria-pressed で伝える
 */
export function SubTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: Props<T>) {
  return (
    <div className="sub-tabs" role="group" aria-label={label}>
      {(Object.keys(tabs) as T[]).map((tab) => (
        <button
          key={tab}
          type="button"
          aria-pressed={tab === value}
          onClick={() => onChange(tab)}
        >
          {tabs[tab]}
        </button>
      ))}
    </div>
  );
}
