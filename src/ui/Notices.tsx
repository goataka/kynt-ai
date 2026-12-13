import type { Employee } from "../domain/employee";
import { noticesFor } from "../usecases/notices";
import type { AppState } from "./useAppState";

type Props = Readonly<{ state: AppState; user: Employee }>;

/** ログインした人に見せる知らせ。年5日の有休など。AC-E04 */
export function Notices({ state, user }: Props) {
  const notices = noticesFor(state.dependencies, user);
  if (notices.length === 0) return null;
  return (
    <section aria-label="お知らせ" className="notices">
      <ul>
        {notices.map((notice) => (
          <li key={notice.message} className={notice.level}>
            {notice.message}
          </li>
        ))}
      </ul>
    </section>
  );
}
