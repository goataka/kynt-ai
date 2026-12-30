import { useId, useLayoutEffect, useRef } from "react";
import { Icon } from "./Icon";
import type { NoticeItem } from "./notice-items";
import type { OpenTimesheet } from "./PersonTimesheet";
import { ignoreRepeatedPress } from "./press-guard";
import { tabLabels, type Tab } from "./tabs";

type Actions = Readonly<{
  /** 開ける画面 */
  tabs: readonly Tab[];
  onOpenTab: (tab: Tab) => void;
  /** 本人の打刻漏れの日の打刻修正を開く（X-09、使いやすさの目標 T-5） */
  onCorrect: (date: string) => void;
  timesheet: OpenTimesheet;
}>;

/** 知らせの直しに行くボタン。1件に1つだけ出す。行き先が無い人には出さない */
function NoticeAction({
  item,
  describedBy,
  actions,
}: Readonly<{
  item: NoticeItem;
  describedBy?: string;
  actions: Actions;
}>) {
  const { correctionDate, timesheet } = item;
  if (correctionDate !== undefined)
    return (
      // 日付は知らせの文にあるため、ボタンには出さずに読み上げの名前にだけ入れ、知らせを短くする。AC-K85
      <button
        type="button"
        aria-label={`${correctionDate}の打刻修正を申請する`}
        onClick={() => actions.onCorrect(correctionDate)}
      >
        打刻修正を申請する
      </button>
    );
  const tab = item.tabs.find((t) => actions.tabs.includes(t));
  if (tab !== undefined)
    return (
      <button
        type="button"
        aria-describedby={describedBy}
        onClick={() => actions.onOpenTab(tab)}
      >
        {tabLabels[tab]}を開く
      </button>
    );
  if (
    timesheet === undefined ||
    !actions.timesheet.canOpen(timesheet.employeeId)
  )
    return null;
  return (
    <button
      type="button"
      aria-describedby={describedBy}
      onClick={({ currentTarget }) =>
        actions.timesheet.open({ ...timesheet, button: currentTarget })
      }
    >
      勤務表を開く
    </button>
  );
}

/**
 * 画面の頭の上に出す知らせの帯。どの画面に何を出すかは bandItemsOf が決める。AC-K45、AC-K107
 * 残りは「ほかのお知らせ」で、右の欄を開いて読む
 */
export function NoticeBand({
  items,
  total,
  onOpenPanel,
  actions,
}: Readonly<{
  items: readonly NoticeItem[];
  total: number;
  onOpenPanel: () => void;
  actions: Actions;
}>) {
  if (items.length === 0) return null;
  const rest = total - items.length;
  return (
    <section aria-label="お知らせ" className="notices">
      {/* 1件だけの時は箇条書きの印を付けず、帯を低くする。AC-K85 */}
      <ul className={items.length === 1 ? "single" : undefined}>
        {items.map((item) => (
          <li key={item.message} className={item.level}>
            {item.message}
            {item.correctionDate !== undefined && (
              <>
                {" "}
                <NoticeAction item={item} actions={actions} />
              </>
            )}
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="notices-rest" onClick={onOpenPanel}>
          ほかのお知らせ（{rest}件）
        </button>
      )}
    </section>
  );
}

/** 上の帯のお知らせのボタン。0件の時は、件数の丸を出さない。AC-K107 */
export function NoticeButton({
  count,
  open,
  onOpen,
}: Readonly<{ count: number; open: boolean; onOpen: () => void }>) {
  return (
    <button
      type="button"
      className="notice-button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={count > 0 ? `お知らせ ${count}件` : "お知らせ"}
      onClick={onOpen}
    >
      <Icon name="notice" />
      <span className="notice-button-label" aria-hidden="true">
        お知らせ
      </span>
      {count > 0 && (
        <span className="tab-count" data-count={count} aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * 全部の知らせを読む欄。右から開き、スマートフォンでは画面いっぱいに出す。AC-K107
 * ブラウザの dialog を使い、開いている間は後ろの画面に移らず、Esc で閉じ、押したボタンへ位置が戻るようにする
 */
export function NoticePanel({
  items,
  onClose,
  actions,
}: Readonly<{
  items: readonly NoticeItem[];
  onClose: () => void;
  actions: Actions;
}>) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    // 欄が画面から消える前に閉じ、開いたボタンへ位置を戻す
    return () => element.close();
  }, []);
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    onClose();
  };
  const go =
    <T,>(move: (value: T) => void) =>
    (value: T) => {
      close();
      move(value);
    };
  const closing: Actions = {
    ...actions,
    onOpenTab: go(actions.onOpenTab),
    onCorrect: go(actions.onCorrect),
    timesheet: { ...actions.timesheet, open: go(actions.timesheet.open) },
  };
  return (
    <dialog
      ref={dialog}
      className="notice-panel"
      aria-labelledby={`${id}-title`}
      // Esc で閉じた時。開き直した後に届いた前の知らせでは、閉じない
      onClose={() => {
        if (!dialog.current?.open) close();
      }}
      // 欄の外の、暗くなった所を押しても閉じる。中のボタンで閉じた時も、ここまで届く
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
        // 続けて押した時に、下に現れたログアウトや打刻のボタンを押さない
        if (closed.current) ignoreRepeatedPress(event);
      }}
    >
      <div className="notice-panel-body">
        <div className="notice-panel-head">
          <h2 id={`${id}-title`}>お知らせ</h2>
          <button type="button" onClick={close}>
            閉じる
          </button>
        </div>
        {items.length === 0 ? (
          <p>お知らせはありません。</p>
        ) : (
          <ul>
            {items.map((item, index) => (
              <li key={item.message} className={item.level}>
                <p id={`${id}-${index}`}>{item.message}</p>
                <NoticeAction
                  item={item}
                  describedBy={`${id}-${index}`}
                  actions={closing}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
