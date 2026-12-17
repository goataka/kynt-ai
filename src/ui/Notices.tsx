import type { Employee } from "../domain/employee";
import { backupReminderFor } from "../usecases/data-management";
import { noticesFor } from "../usecases/notices";
import { storageWarningFor } from "./storage-notice";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  storageUsage: () => number | undefined;
}>;

/**
 * ログインした人に見せる知らせ。年5日の有休など。AC-E04
 * システム管理者には、データを失わないための知らせも出す。容量の予告（AC-K19）と、書き出しの促し（AC-K18）
 * 上限を超えた知らせをいちばん上にし、2件目からは畳む（AC-K45）
 */
export function Notices({ state, user, storageUsage }: Props) {
  const dataNotices = [
    storageWarningFor(user, storageUsage()),
    backupReminderFor(state.dependencies, user),
  ].filter((message) => message !== undefined);
  const notices = noticesFor(state.dependencies, user).map(
    ({ message, level }) => ({ message, level }),
  );
  const items = [
    ...notices.filter((notice) => notice.level === "violation"),
    ...dataNotices.map((message) => ({ message, level: "warning" })),
    ...notices.filter((notice) => notice.level !== "violation"),
  ];
  // 主の操作を押し下げないよう、いちばん重い1件だけを出し、ほかは件数を出して畳む。AC-K45
  const [first, ...rest] = items;
  if (first === undefined) return null;
  const itemOf = ({ message, level }: (typeof items)[number]) => (
    <li key={message} className={level}>
      {message}
    </li>
  );
  return (
    <section aria-label="お知らせ" className="notices">
      <ul>{itemOf(first)}</ul>
      {rest.length > 0 && (
        <details>
          <summary>ほかのお知らせ（{rest.length}件）</summary>
          <ul>{rest.map(itemOf)}</ul>
        </details>
      )}
    </section>
  );
}
