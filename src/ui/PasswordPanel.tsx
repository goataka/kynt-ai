import { useState } from "react";
import type { Employee } from "../domain/employee";
import {
  changePassword,
  minimumPasswordLength,
  canHrIssuePasswordFor,
  resetPassword,
} from "../usecases/auth";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 本人が自分のパスワードを変えた後に呼ぶ。端末に残したログインを続けるため（AC-K78） */
  onOwnPasswordChanged?: () => void;
}>;

export function PasswordPanel({
  state,
  user,
  onError,
  onOwnPasswordChanged,
}: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  // 済んだ知らせは、読み上げが拾えるよう画面に1つだけ置き、発行の欄と分け合う。AC-K31
  const [status, setStatus] = useStatusMessage();
  const { record, fieldProps } = useFieldErrors();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatus(undefined);
    const message = await state.runAsync(
      () => changePassword(state.dependencies, user.id, current, next),
      record(),
    );
    onError(message);
    if (message === undefined) {
      onOwnPasswordChanged?.();
      setCurrent("");
      setNext("");
      setStatus("パスワードを変えました。");
    }
  };

  return (
    <section aria-labelledby="password-heading">
      <h2 id="password-heading">パスワード</h2>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          今のパスワード
          <input
            type="password"
            value={current}
            autoComplete="current-password"
            onChange={(event) => setCurrent(event.target.value)}
            {...fieldProps("current")}
          />
        </label>
        <label>
          新しいパスワード（{minimumPasswordLength}文字以上）
          <input
            type="password"
            value={next}
            autoComplete="new-password"
            onChange={(event) => setNext(event.target.value)}
            {...fieldProps("next")}
          />
        </label>
        <button type="submit">変える</button>
      </form>
      <p className="hint">
        パスワードはこのブラウザの中にハッシュで保存します。ほかのサービスで使っているパスワードは使わないでください。
      </p>
      {(user.roles.includes("admin") || user.roles.includes("hr")) && (
        <ResetPasswordForm
          state={state}
          user={user}
          onError={onError}
          onDone={setStatus}
        />
      )}
      <StatusMessage shown={status} />
    </section>
  );
}

/** システム管理者が、従業員のパスワードを発行または再設定する。人事・労務は、新しく入った人に発行する（AC-K75） */
function ResetPasswordForm({
  state,
  user,
  onError,
  onDone,
}: Props & Readonly<{ onDone: (message: string | undefined) => void }>) {
  // 人事・労務は、まだパスワードの無い、従業員の役割だけの人にだけ発行できる（AC-K75）
  const isAdmin = user.roles.includes("admin");
  const employees = state.dependencies.repositories.employees
    .list()
    .filter(
      ({ id }) =>
        isAdmin || canHrIssuePasswordFor(state.dependencies, user.id, id),
    );
  const [targetId, setTargetId] = useState(employees[0]?.id ?? "");
  const [password, setPassword] = useState("");
  const { record, fieldProps } = useFieldErrors();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    onDone(undefined);
    const message = await state.runAsync(
      () => resetPassword(state.dependencies, user.id, targetId, password),
      record(),
    );
    onError(message);
    if (message === undefined) {
      setPassword("");
      onDone(`${targetId} のパスワードを発行しました。`);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <h3>{isAdmin ? "パスワードの発行と再設定" : "パスワードの発行"}</h3>
      {!isAdmin && (
        <LongHint summary="人事・労務が発行できるのは、まだパスワードの無い、従業員の役割だけで、上長でも代理承認者でもない人です。">
          上長、代理承認者、ほかの役割を持つ人と、パスワードを忘れた人の再設定は、システム管理者に頼んでください。
        </LongHint>
      )}
      <LongHint summary="ここで決めるのは、最初のログインに使う仮のパスワードです。本人には、画面の外で直接伝えてください。">
        本人は最初のログインで自分のパスワードに決め直すまで、ほかの画面を使えません。システム管理者も、決め直した後のパスワードは分かりません。
      </LongHint>
      <label>
        従業員
        <select
          value={targetId}
          onChange={(event) => setTargetId(event.target.value)}
        >
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.id} {employee.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        発行するパスワード
        <input
          type="password"
          value={password}
          autoComplete="new-password"
          onChange={(event) => setPassword(event.target.value)}
          {...fieldProps("password")}
        />
      </label>
      <button type="submit" className="secondary">
        発行する
      </button>
    </form>
  );
}
