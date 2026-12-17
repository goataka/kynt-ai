import { login, loginUnrecordedMessage } from "../usecases/auth";
import { testPassword } from "../demo/test-data";
import { Tab, tabLabels } from "./tabs";
import type { AppState } from "./useAppState";

/** 試す役割の並び。最初のボタンへ、試しのデータを読み込んだ時に移る */
export const tryAsFirstButtonId = "try-as-first";

/**
 * 試しのデータで、役割ごとの人と、その役割が毎日使う画面。AC-K42
 * 利用者：導入を考える経営者と人事・労務。番号とパスワードを調べずに、役割ごとに実際に使う画面から試したい（U-31）
 */
export const trialRoles = [
  {
    id: "E004",
    role: "従業員",
    does: "出勤と退勤を打刻し、勤務表と残業時間を見る",
    tab: Tab.punch,
  },
  {
    id: "E003",
    role: "上長",
    does: "部下の申請を承認し、残業が多い人をつかむ",
    tab: Tab.approval,
  },
  {
    id: "E002",
    role: "人事・労務",
    does: "月の勤怠を締め、給与向けのCSVを出す",
    tab: Tab.closing,
  },
  {
    id: "E001",
    role: "経営者",
    does: "全社の36協定と年休の状況を見る",
    tab: Tab.status,
  },
  {
    id: "E010",
    role: "監査",
    does: "誰が、いつ、何を変えたかをたどる",
    tab: Tab.audit,
  },
] as const;

type Props = Readonly<{
  state: AppState;
  onLogin: (employeeId: string, tab: Tab) => void;
  onError: (message: string | undefined) => void;
}>;

/** 試しのデータを読み込んだ後、ログインの前に出す。役割を選ぶと、その人でログインし、その役割の画面を開く */
export function TryAsPanel({ state, onLogin, onError }: Props) {
  const employees = state.dependencies.repositories.employees.list();
  const tryAs = async (id: string, tab: Tab) => {
    onError(undefined);
    let recorded = true;
    const failure = await state.runAsync(async () => {
      const result = await login(state.dependencies, id, testPassword);
      recorded = result.recorded;
      onLogin(result.employee.id, tab);
    });
    onError(failure ?? (recorded ? undefined : loginUnrecordedMessage));
  };

  return (
    <section aria-labelledby="try-as-heading" className="try-as">
      <h2 id="try-as-heading">役割を選んで試す</h2>
      <p>
        試しの会社の人として入り、その役割で毎日使う画面から始めます。役割を替えるときは、ログアウトして選び直します。
      </p>
      <ul className="try-as-list">
        {trialRoles.map((item, index) => {
          const person = employees.find((e) => e.id === item.id);
          if (!person) return null;
          return (
            <li key={item.id}>
              <span className="try-as-role">{item.role}</span>
              <span className="try-as-person">
                {person.name}（{person.department}）
              </span>
              <span className="try-as-does">
                {item.does}。最初の画面：{tabLabels[item.tab]}
              </span>
              <button
                type="button"
                className={index === 0 ? "primary" : undefined}
                id={index === 0 ? tryAsFirstButtonId : undefined}
                onClick={() => void tryAs(item.id, item.tab)}
              >
                {item.role}として入る
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
