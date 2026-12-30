import type { Employee } from "../domain/employee";
import { isDemoData } from "../usecases/data-management";
import { Tab, tabLabels } from "./tabs";
import type { AppState } from "./useAppState";

/** 自社で始めた後に登録するものの順。運用の手引きの「初めの設定」と同じ */
const setupSteps: readonly Readonly<{ tab: Tab; label: string }>[] = [
  { tab: Tab.workStyles, label: tabLabels.workStyles },
  { tab: Tab.company, label: tabLabels.company },
  { tab: Tab.overtime, label: tabLabels.overtime },
  // 画面の名前では何を決めるかが分からない2つは、することの名前にする
  { tab: Tab.closing, label: "締め日" },
  { tab: Tab.employees, label: tabLabels.employees },
  { tab: Tab.password, label: "仮のパスワード" },
];

/** 自社で始めた時に、最初に開く画面 */
export const firstSetupTab: Tab = Tab.workStyles;

/** 自社で始めたばかりで、ほかの人がまだ入れない時。導入する担当が、設定から始める */
export function isSettingUp(state: AppState, user: Employee) {
  const { employees, credentials } = state.dependencies.repositories;
  return (
    user.roles.includes("admin") &&
    !isDemoData(state.dependencies) &&
    !employees
      .list()
      .some(({ id }) => id !== user.id && credentials.find(id) !== undefined)
  );
}

type Props = Readonly<{
  state: AppState;
  user: Employee;
  shownTab: Tab;
  onOpen: (tab: Tab) => void;
}>;

/**
 * 自社で始めたシステム管理者に、次に登録するものを順に出す。AC-K97
 * 利用者：導入する担当（P-10）。入った後、何から登録するかが分からなかった。ほかの人が入れるようになったら出さない
 */
export function SetupSteps({ state, user, shownTab, onOpen }: Props) {
  if (!isSettingUp(state, user)) return null;
  return (
    <section className="setup-steps" aria-label="はじめの登録">
      <p>
        <strong>はじめの登録</strong>
        ：番号の順に、会社に合わせて登録します。1から4には初めの値が入っているので、急ぐ時は5から始められます。
      </p>
      <ol className="steps">
        {setupSteps.map(({ tab, label }) => (
          <li key={tab}>
            <button
              type="button"
              className="secondary"
              aria-current={tab === shownTab ? "step" : undefined}
              onClick={() => onOpen(tab)}
            >
              {label}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
