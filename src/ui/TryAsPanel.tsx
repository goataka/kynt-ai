import { toBusinessDate } from "../domain/business-date";
import { employeesOn } from "../domain/employee";
import { login, loginUnrecordedMessage } from "../usecases/auth";
import { testPassword } from "../demo/test-data";
import { isOutdatedDemoData } from "../usecases/data-management";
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

/**
 * 試しのデータで、働き方ごとに1か月の勤怠が入った人。T-11
 * 利用者：導入を考える人事・労務と経営者。自社の働き方（フレックス、変形など）で、計算と画面が合うかを確かめたい（U-31）
 * 対応表は docs/requirements/test-data.md の「働き方ごとの試し」
 */
export const trialWorkStyles = [
  {
    id: "E004",
    style: "固定時間",
    check: "1日8時間と週40時間を超えた法定外、深夜、打刻漏れ",
  },
  {
    id: "E026",
    style: "短時間勤務",
    check: "所定6時間を超えて8時間までの所定外と、法定外の違い",
  },
  {
    id: "E024",
    style: "フレックス",
    check: "日ごとに違う始業と終業、月の総枠と法定外",
  },
  {
    id: "E036",
    style: "1か月単位の変形",
    check: "長い日と短い日の割り当てと、日、週、月の法定外",
  },
  {
    id: "E025",
    style: "1年単位の変形",
    check: "1日10時間までの割り当てと、対象期間で数える法定外",
  },
  {
    id: "E038",
    style: "フレックス（3か月清算）",
    check: "清算期間の総枠と、今までの総労働",
  },
  {
    id: "E032",
    style: "週3日の短時間",
    check: "週3日の所定と、年次有給休暇の比例付与",
  },
  {
    id: "E034",
    style: "シフト",
    check: "早番と遅番の割り当てと、その日の所定",
  },
  {
    id: "E040",
    style: "裁量労働（みなし）",
    check: "実際の時間にかかわらず、みなし9時間で数えること",
  },
  {
    id: "E021",
    style: "管理監督者",
    check: "時間外は付かず、深夜の時間だけを数えること",
  },
  {
    id: "E031",
    style: "テレワーク",
    check: "在宅と会社の打刻が、働く場所ごとに残ること",
  },
] as const;

type Props = Readonly<{
  state: AppState;
  onLogin: (employeeId: string, tab: Tab) => void;
  onError: (message: string | undefined) => void;
}>;

/** 試しのデータを読み込んだ後、ログインの前に出す。役割を選ぶと、その人でログインし、その役割の画面を開く */
export function TryAsPanel({ state, onLogin, onError }: Props) {
  // 異動の適用日を過ぎた人は、新しい所属で出す（要件 H-06）
  const today = toBusinessDate(state.dependencies.now());
  const employees = employeesOn(
    state.dependencies.repositories.employees.list(),
    today,
  );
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
      {isOutdatedDemoData(state.dependencies) && (
        <p role="status" className="try-as-outdated">
          このブラウザには、前の版で読み込んだ試しのデータが残っています。会社の名前や人の数が、紹介ページの説明と違います。新しい試しのデータにするには、経営者で入り、データ管理の「試しのデータで置き換える」を押します。
        </p>
      )}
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
      {/* 働き方ごとの試しは畳み、役割を選ぶことを主にする（デザインの方針「1画面に置く量」）。T-11 */}
      <details className="try-as-styles">
        <summary>働き方を選んで試す（{trialWorkStyles.length}種類）</summary>
        <p>
          その働き方の人として入り、12月の勤務表を開きます。計算が自社の働き方に合うかを確かめられます。
        </p>
        <ul className="try-as-list">
          {trialWorkStyles.map((item) => {
            const person = employees.find((e) => e.id === item.id);
            if (!person) return null;
            return (
              <li key={item.id}>
                <span className="try-as-role">{item.style}</span>
                <span className="try-as-person">
                  {person.name}（{person.department}）
                </span>
                <span className="try-as-does">見るところ：{item.check}</span>
                <button
                  type="button"
                  onClick={() => void tryAs(item.id, Tab.timesheet)}
                >
                  {item.style}で試す
                </button>
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
