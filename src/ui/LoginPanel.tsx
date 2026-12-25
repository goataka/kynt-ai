import { useState } from "react";
import { login, loginUnrecordedMessage } from "../usecases/auth";
import type { AppState } from "./useAppState";

/** 従業員番号の欄。試しのデータを読み込んだ時とログアウトした時に、ここへ移る */
export const loginIdFieldId = "login-employee-id";

type Props = Readonly<{
  state: AppState;
  onLogin: (employeeId: string) => void;
  onError: (message: string | undefined) => void;
}>;

export function LoginPanel({ state, onLogin, onError }: Props) {
  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const id = employeeId.trim();
    // 前の失敗の知らせは、新しいログインを始めた時に消す。確かめている間と成功した後に、古い知らせを残さない。AC-J04
    onError(undefined);
    let recorded = true;
    const failure = await state.runAsync(async () => {
      const result = await login(state.dependencies, id, password);
      recorded = result.recorded;
      setPassword("");
      onLogin(result.employee.id);
    });
    // 保存の容量がいっぱいでも、ログインは通し、記録を残せなかったことと次にすることを出す。AC-K14
    onError(failure ?? (recorded ? undefined : loginUnrecordedMessage));
  };

  return (
    <section aria-labelledby="login-heading">
      <h2 id="login-heading">ログイン</h2>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          従業員番号
          <input
            id={loginIdFieldId}
            value={employeeId}
            autoComplete="username"
            onChange={(event) => setEmployeeId(event.target.value)}
          />
        </label>
        <label>
          パスワード
          <input
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button type="submit">ログイン</button>
      </form>
      <p className="hint">
        パスワードは、システム管理者か人事・労務が発行します。忘れた時は、システム管理者に再設定を頼んでください。ほかで使っているパスワードは使わないでください。
      </p>
      <p className="hint">
        試しのデータでは、全員のパスワードは「kynt-demo」です。役割ごとの従業員番号は、
        <a href="../#try">試しのアカウントの一覧</a>にあります。
      </p>
    </section>
  );
}
