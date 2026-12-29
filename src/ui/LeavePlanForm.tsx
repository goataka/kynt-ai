import { useState, type FormEvent } from "react";
import { dateInputMax } from "./date-input";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { RequestStatus } from "../domain/request";
import { withdrawDesignation } from "../usecases/leave-designation";
import { agreementMaxLength, planLeave } from "../usecases/leave-plan";
import type { AppState } from "./useAppState";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/**
 * 年次有給休暇の計画的付与。人事・労務だけが使う。要件 E-15、受け入れ基準 AC-E40
 * 利用者：夏季休暇や年末年始の計画年休を、表計算と手入力で配っている人事・労務（U-58）
 */
export function LeavePlanForm({ state, user, onError }: Props) {
  const { dependencies } = state;
  const today = toBusinessDate(dependencies.now());
  const active = dependencies.repositories.employees
    .list()
    .filter((e) => e.retireDate === undefined || e.retireDate >= today);
  const upcoming = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.plan !== undefined &&
        r.status === RequestStatus.approved &&
        r.targetDate > today,
    )
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  const [date, setDate] = useState("");
  const [agreement, setAgreement] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const [status, setStatus] = useState<string | undefined>(undefined);

  const report = (error: string | undefined, done: string) => {
    onError(error);
    setStatus(error === undefined ? done : undefined);
  };
  const toggle = (id: string, checked: boolean) =>
    setChosen(checked ? [...chosen, id] : chosen.filter((c) => c !== id));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let count = 0;
    const error = state.run(() => {
      count = planLeave(dependencies, user, {
        employeeIds: chosen,
        date,
        agreement,
      }).length;
    });
    report(
      error,
      `${count}人の${date}を、計画的付与の年次有給休暇にしました。`,
    );
    if (error === undefined) setChosen([]);
  };

  const withdraw = (requestId: string, label: string) => {
    const error = state.run(() =>
      withdrawDesignation(
        dependencies,
        user,
        requestId,
        reasons[requestId] ?? "",
      ),
    );
    report(error, `${label}の計画的付与を取り消しました。`);
  };

  return (
    <section aria-labelledby="leave-plan-heading">
      <h3 id="leave-plan-heading">年次有給休暇の計画的付与</h3>
      {/* 計画的付与は年に数回しか使わないため、たたんで出す（AC-E43） */}
      <details className="agreement-view">
        <summary>計画的付与を見る、入れる</summary>
        <LongHint
          summary={
            "労使協定で決めた日に会社が年休を取らせます。本人が自由に使う5日は残します（労働基準法第39条第6項）。週の所定労働日数の少ない人は働く曜日を確かめないので、その人の働く日を選んでください。"
          }
        >
          取らせられるのは、付与の日に持っている日数から5日を残した分までです。入れた日は承認済みの休暇になり、年5日の取得にも数えます。1人でも入れられない人がいれば、誰にも入れません。シフトの人は割り当てのある日だけに入れられます。
        </LongHint>
        <form onSubmit={submit}>
          <fieldset>
            <legend>計画的付与を入れる</legend>
            <label>
              計画的付与の日
              <input
                type="date"
                max={dateInputMax}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              元になった労使協定（名前か締結日）
              <input
                value={agreement}
                maxLength={agreementMaxLength}
                onChange={(e) => setAgreement(e.target.value)}
              />
            </label>
            <details>
              <summary>
                年休を取らせる人（{chosen.length}人を選んでいます）
              </summary>
              <button
                type="button"
                onClick={() => setChosen(active.map((e) => e.id))}
              >
                在籍の全員を選ぶ
              </button>
              {active.map((e) => (
                <label key={e.id}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(e.id)}
                    onChange={(event) => toggle(e.id, event.target.checked)}
                  />
                  {e.id} {e.name}に入れる
                </label>
              ))}
            </details>
            <button type="submit">選んだ人に計画的付与を入れる</button>
          </fieldset>
        </form>
        {upcoming.length > 0 && (
          <ul aria-label="これからの計画的付与">
            {upcoming.map((request) => {
              const label = `${request.applicantId}の${request.targetDate}`;
              return (
                <li key={request.id}>
                  {label}（{request.plan?.agreement}）
                  <label>
                    {label}の計画的付与を取り消す理由
                    <input
                      value={reasons[request.id] ?? ""}
                      onChange={(e) =>
                        setReasons({ ...reasons, [request.id]: e.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => withdraw(request.id, label)}
                  >
                    {label}の計画的付与を取り消す
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {status && <p role="status">{status}</p>}
      </details>
    </section>
  );
}
