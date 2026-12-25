import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import {
  RequestKind,
  requestKindLabels,
  type RequestKind as RequestKindType,
} from "../domain/request";
import type { ChangeNote } from "../domain/rule-change";
import { saveTwoStepApprovalKinds } from "../usecases/settings";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { AppState } from "./useAppState";
import { LongHint } from "./LongHint";

type FormProps = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  onDone: (message: string | undefined) => void;
}>;

/**
 * 2段の承認にする申請の種類。要件 D-07、受け入れ基準 AC-D29
 * 利用者：残業や休日出勤を、課長だけでなく部長にも承認させたい会社の人事・労務と経営者（U-10）
 */
export function TwoStepApprovalForm({
  state,
  user,
  onError,
  onDone,
}: FormProps) {
  const current =
    state.dependencies.repositories.settings.get().twoStepApprovalKinds ?? [];
  const [kinds, setKinds] = useState<readonly RequestKindType[]>(current);
  const [note, setNote] = useState<ChangeNote>({});
  const toggle = (kind: RequestKindType, checked: boolean) =>
    setKinds(checked ? [...kinds, kind] : kinds.filter((k) => k !== kind));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const message = state.run(() => {
      changed = saveTwoStepApprovalKinds(state.dependencies, user, kinds, note);
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : changed
          ? "2段の承認にする申請の種類を決めました。"
          : "2段の承認にする申請の種類は変わっていません。",
    );
  };
  return (
    <form onSubmit={submit}>
      <h3>2段の承認</h3>
      <LongHint
        summary={
          "選んだ種類の申請は、直属の上長の後に、その上長の上長も承認して決まります。"
        }
      >
        どちらの上長も、代理承認者が代わりに承認できます。上長の上長がいない人の申請は、1段で決まります。どれも選ばなければ、すべて1段です。
      </LongHint>
      <fieldset>
        <legend>2段の承認にする申請の種類</legend>
        {Object.values(RequestKind).map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              checked={kinds.includes(kind)}
              onChange={(e) => toggle(kind, e.target.checked)}
            />
            {requestKindLabels[kind]}を2段の承認にする
          </label>
        ))}
      </fieldset>
      <ChangeNoteFields subject="2段の承認" note={note} onChange={setNote} />
      <button type="submit" className="secondary">
        2段の承認を決める
      </button>
    </form>
  );
}
