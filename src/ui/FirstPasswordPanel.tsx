import { useState } from "react";
import type { Employee } from "../domain/employee";
import { changePassword, minimumPasswordLength } from "../usecases/auth";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 本人が自分のパスワードを決めた後に呼ぶ。端末に残したログインを続けるため（AC-K78） */
  onOwnPasswordChanged?: () => void;
}>;

/**
 * システム管理者が発行した仮のパスワードでログインした人に、自分のパスワードを決めてもらう画面
 * 決めるまでは、ほかの画面を出さない。発行した人が仮のパスワードを知っているため。要件 K-22、AC-K34
 */
export function FirstPasswordPanel({
  state,
  user,
  onError,
  onOwnPasswordChanged,
}: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const { record, fieldProps } = useFieldErrors();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const message = await state.runAsync(
      () => changePassword(state.dependencies, user.id, current, next),
      record(),
    );
    onError(message);
    if (message === undefined) onOwnPasswordChanged?.();
  };

  return (
    <section aria-labelledby="first-password-heading">
      <h2 id="first-password-heading">自分のパスワードを決める</h2>
      <p>
        今のパスワードは、システム管理者が発行した仮のものです。自分だけが知るパスワードに変えると、ほかの画面を使えます。
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          発行されたパスワード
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
        <button type="submit">パスワードを決める</button>
      </form>
      <p className="hint">
        ほかのサービスで使っているパスワードは使わないでください。
      </p>
    </section>
  );
}
