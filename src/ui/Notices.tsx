import type { Employee } from "../domain/employee";
import { backupReminderFor } from "../usecases/data-management";
import { rankedNoticesFor } from "../usecases/notices";
import { storageWarningFor } from "./storage-notice";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  storageUsage: () => number | undefined;
  /** 本人の打刻漏れの日の打刻修正を開く（X-09、使いやすさの目標 T-5） */
  onCorrect: (date: string) => void;
}>;

/**
 * ログインした人に見せる知らせ。年5日の有休など。AC-E04
 * システム管理者には、データを失わないための知らせも出す。容量の予告（AC-K19）と、書き出しの促し（AC-K18）
 * 上限を超えた知らせはすべて出し、ほかは法令の知らせを先にして1件だけを出し、残りは畳む（AC-K45）
 */
export function Notices({ state, user, storageUsage, onCorrect }: Props) {
  const dataNotices = [
    storageWarningFor(user, storageUsage()),
    backupReminderFor(state.dependencies, user),
  ].filter((message) => message !== undefined);
  // 上限超過、法令で知らせるもの、打刻漏れ、データの知らせの順。AC-K45
  const items = [
    ...rankedNoticesFor(state.dependencies, user).map(
      ({ message, level, correctionDate }) => ({
        message,
        level,
        correctionDate,
      }),
    ),
    ...dataNotices.map((message) => ({
      message,
      level: "warning",
      correctionDate: undefined,
    })),
  ];
  // 主の操作を押し下げないよう、上限超過はすべて、ほかは先頭の1件だけを出し、残りは件数を出して畳む
  const violations = items.filter((item) => item.level === "violation");
  const shown = violations.length > 0 ? violations : items.slice(0, 1);
  const rest = items.slice(shown.length);
  if (shown.length === 0) return null;
  const itemOf = ({
    message,
    level,
    correctionDate,
  }: (typeof items)[number]) => (
    <li key={message} className={level}>
      {message}
      {correctionDate !== undefined && (
        <>
          {" "}
          {/* 日付は知らせの文にあるため、ボタンには出さずに読み上げの名前にだけ入れ、知らせを短くする。AC-K85 */}
          <button
            type="button"
            aria-label={`${correctionDate}の打刻修正を申請する`}
            onClick={() => onCorrect(correctionDate)}
          >
            打刻修正を申請する
          </button>
        </>
      )}
    </li>
  );
  return (
    <section aria-label="お知らせ" className="notices">
      {/* 1件だけの時は箇条書きの印を付けず、帯を低くする。AC-K85 */}
      <ul className={shown.length === 1 ? "single" : undefined}>
        {shown.map(itemOf)}
      </ul>
      {rest.length > 0 && (
        <details>
          <summary>ほかのお知らせ（{rest.length}件）</summary>
          <ul>{rest.map(itemOf)}</ul>
        </details>
      )}
    </section>
  );
}
