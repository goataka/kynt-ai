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
 */
export function Notices({ state, user, storageUsage }: Props) {
  const dataNotices = [
    storageWarningFor(user, storageUsage()),
    backupReminderFor(state.dependencies, user),
  ].filter((message) => message !== undefined);
  const notices = noticesFor(state.dependencies, user);
  if (notices.length + dataNotices.length === 0) return null;
  return (
    <section aria-label="お知らせ" className="notices">
      <ul>
        {dataNotices.map((message) => (
          <li key={message} className="warning">
            {message}
          </li>
        ))}
        {notices.map((notice) => (
          <li key={notice.message} className={notice.level}>
            {notice.message}
          </li>
        ))}
      </ul>
    </section>
  );
}
