import { useState } from "react";
import type { Employee } from "../domain/employee";
import {
  changePassword,
  minimumPasswordLength,
  resetPassword,
} from "../usecases/auth";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

export function PasswordPanel({ state, user, onError }: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  const { record, fieldProps } = useFieldErrors();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setDone(false);
    const message = await state.runAsync(
      () => changePassword(state.dependencies, user.id, current, next),
      record(),
    );
    onError(message);
    if (message === undefined) {
      setCurrent("");
      setNext("");
      setDone(true);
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
      {done && <p role="status">パスワードを変えました。</p>}
      <p className="hint">
        実証版のため、パスワードはこのブラウザの中にハッシュで保存します。ほかのサービスで使っているパスワードは使わないでください。
      </p>
      {user.roles.includes("admin") && (
        <ResetPasswordForm state={state} user={user} onError={onError} />
      )}
    </section>
  );
}

/** システム管理者が、従業員のパスワードを発行または再設定する */
function ResetPasswordForm({ state, user, onError }: Props) {
  const employees = state.dependencies.repositories.employees.list();
  const [targetId, setTargetId] = useState(employees[0]?.id ?? "");
  const [password, setPassword] = useState("");
  const [doneFor, setDoneFor] = useState<string>();
  const { record, fieldProps } = useFieldErrors();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setDoneFor(undefined);
    const message = await state.runAsync(
      () => resetPassword(state.dependencies, user.id, targetId, password),
      record(),
    );
    onError(message);
    if (message === undefined) {
      setPassword("");
      setDoneFor(targetId);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <h3>パスワードの発行と再設定</h3>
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
      <button type="submit">発行する</button>
      {doneFor && <p role="status">{doneFor} のパスワードを発行しました。</p>}
    </form>
  );
}
