import { useEffect, useRef, useState, type FormEvent } from "react";
import { dateInputMax } from "./date-input";
import type { Employee } from "../domain/employee";
import { toBusinessDate } from "../domain/business-date";
import {
  designateLeave,
  designationShortagesOf,
  upcomingDesignationsOf,
  withdrawDesignation,
} from "../usecases/leave-designation";
import type { AppState } from "./useAppState";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 全員の表の「時季指定へ」で選んだ人。同じ人をもう一度押した時も進めるよう、押すたびに新しくする（AC-E47） */
  target?: Readonly<{ employeeId: string }> | undefined;
}>;

/**
 * 年次有給休暇の時季指定。人事・労務だけが使う。要件 E-12、受け入れ基準 AC-E30 から AC-E32
 * 年5日に足りない人と日数を出し、本人の意見を聞いたうえで日を指定する
 */
const designationRule =
  "年10日以上付与された人が基準日から1年に5日取れていない時は、会社が日を決めて取らせます。日を決める前に本人の意見を聞きます（労働基準法第39条第7項）。対象の人と指定の仕方を就業規則に書いておく必要があります。";
const designationDetail =
  "取らせるのは足りない日数です。本人が取った日と、承認済みや申請中の取る予定の日は5日から引きます。できるだけ本人の希望に沿う日にします（施行規則第24条の6）。";

export function LeaveDesignationForm({ state, user, onError, target }: Props) {
  const { dependencies } = state;
  const today = toBusinessDate(dependencies.now());
  const employees = dependencies.repositories.employees.list();
  const shortages = employees.flatMap((employee) =>
    designationShortagesOf(dependencies, employee).map((s) => ({
      employee,
      ...s,
    })),
  );
  const upcoming = upcomingDesignationsOf(dependencies);
  const [employeeId, setEmployeeId] = useState("");
  const selectedId = shortages.some((s) => s.employee.id === employeeId)
    ? employeeId
    : (shortages[0]?.employee.id ?? "");
  const [date, setDate] = useState("");
  const [heardOn, setHeardOn] = useState(today);
  const [opinion, setOpinion] = useState("");
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const [status, setStatus] = useState<string | undefined>(undefined);
  const fieldsRef = useRef<HTMLFieldSetElement>(null);
  /** 書きかけの日と意見は、前に選んでいた人のもの。別の人の記録にしない */
  const selectEmployee = (id: string) => {
    setEmployeeId(id);
    setDate("");
    setHeardOn(today);
    setOpinion("");
  };
  const [lastTarget, setLastTarget] = useState(target);
  if (target !== lastTarget) {
    setLastTarget(target);
    setStatus(undefined);
    if (target && target.employeeId !== selectedId)
      selectEmployee(target.employeeId);
  }
  useEffect(() => {
    if (!target) return;
    // 日の欄に置くと、続けて押した Enter が書きかけの指定を送る（D-091）。まとまりに置き、送る前に欄を通らせる
    fieldsRef.current?.focus({ preventScroll: true });
    fieldsRef.current?.scrollIntoView?.({ block: "center" });
  }, [target]);

  const report = (error: string | undefined, done: string) => {
    onError(error);
    setStatus(error === undefined ? done : undefined);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const error = state.run(() =>
      designateLeave(dependencies, user, {
        employeeId: selectedId,
        date,
        heardOn,
        opinion,
      }),
    );
    report(error, `${selectedId}の${date}を、年次有給休暇の日に指定しました。`);
    if (error === undefined) {
      setDate("");
      setOpinion("");
    }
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
    report(error, `${label}の時季指定を取り消しました。`);
  };

  return (
    <section aria-labelledby="designation-heading">
      <h3 id="designation-heading">年次有給休暇の時季指定</h3>
      {/* 5日に足りない人がいない時は、きまりの説明もたたむ（AC-E43） */}
      {shortages.length > 0 ? (
        <LongHint summary={designationRule}>{designationDetail}</LongHint>
      ) : (
        <details className="hint-more">
          <summary>くわしく</summary>
          <p className="hint">
            {designationRule}
            {designationDetail}
          </p>
        </details>
      )}
      <ul aria-label="時季指定で取らせる日数">
        {shortages.length === 0 && <li>5日に足りない人はいません。</li>}
        {shortages.map((s) => (
          <li key={`${s.employee.id}-${s.grantDate}`}>
            {s.employee.id} {s.employee.name}：{s.grantDate}の付与、{s.lastDay}
            までに、あと{s.shortage}日
            {s.shortage < 1 &&
              "（1日に満たないため全日では指定できません。本人と話して半日の休暇を申請してもらってください）"}
          </li>
        ))}
      </ul>
      {shortages.length > 0 && (
        <form onSubmit={submit}>
          <fieldset ref={fieldsRef} tabIndex={-1}>
            <legend>時季を指定する</legend>
            <label>
              時季を指定する従業員
              <select
                value={selectedId}
                onChange={(e) => selectEmployee(e.target.value)}
              >
                {[...new Set(shortages.map((s) => s.employee))].map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.id} {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              指定する日
              <input
                type="date"
                max={dateInputMax}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              本人の意見を聞いた日
              <input
                type="date"
                max={dateInputMax}
                value={heardOn}
                onChange={(e) => setHeardOn(e.target.value)}
              />
            </label>
            <label>
              本人の意見
              <textarea
                value={opinion}
                onChange={(e) => setOpinion(e.target.value)}
              />
            </label>
            <button type="submit">時季を指定する</button>
          </fieldset>
        </form>
      )}
      {upcoming.length > 0 && (
        <ul aria-label="これからの時季指定">
          {upcoming.map((request) => {
            const label = `${request.applicantId}の${request.targetDate}`;
            return (
              <li key={request.id}>
                {label}（{request.designation?.heardOn}
                に聞いた意見：{request.designation?.opinion}）
                <label>
                  {label}を取り消す理由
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
                  {label}の指定を取り消す
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
