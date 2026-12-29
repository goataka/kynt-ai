import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import type { ChangeNote } from "../domain/rule-change";
import {
  hourlyAnnualLeaveAgreementMaxLength,
  saveHourlyAnnualLeaveAgreement,
} from "../usecases/settings";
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
 * 時間単位の年次有給休暇の労使協定。要件 E-06、受け入れ基準 AC-E41
 * 利用者：数時間の通院や子どもの行事のために、半日の年休を使っている従業員と、それを管理する人事・労務（U-18）
 */
export function HourlyAnnualLeaveForm({
  state,
  user,
  onError,
  onDone,
}: FormProps) {
  const current =
    state.dependencies.repositories.settings.get().hourlyAnnualLeaveAgreement ??
    "";
  const [agreement, setAgreement] = useState(current);
  const [note, setNote] = useState<ChangeNote>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const message = state.run(() => {
      changed = saveHourlyAnnualLeaveAgreement(
        state.dependencies,
        user,
        agreement,
        note,
      );
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : changed
          ? "時間単位の年休の協定を決めました。"
          : "時間単位の年休の協定は変わっていません。",
    );
  };
  return (
    <form onSubmit={submit}>
      <h3>時間単位の年休</h3>
      <LongHint
        summary={
          "労使協定の名前か締結日を入れると、年次有給休暇を1時間単位で1年に5日分まで申請できます（労働基準法第39条第4項）。時間単位で取った分は、年5日の取得には数えません。"
        }
      >
        1日分の時間数は、その日の1日の所定労働時間を時間に切り上げた数です。空にすると、時間単位では取れなくなります。
      </LongHint>
      <label>
        時間単位の年休の労使協定（名前か締結日）
        <input
          value={agreement}
          maxLength={hourlyAnnualLeaveAgreementMaxLength}
          onChange={(event) => setAgreement(event.target.value)}
        />
      </label>
      <ChangeNoteFields
        subject="時間単位の年休"
        note={note}
        onChange={setNote}
      />
      <button type="submit" className="secondary">
        時間単位の年休の協定を決める
      </button>
    </form>
  );
}
