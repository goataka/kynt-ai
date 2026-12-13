import { useState } from "react";
import { loadTestData } from "../demo/test-data";
import { createFirstAdmin, minimumPasswordLength } from "../usecases/auth";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";

type Props = Readonly<{
  state: AppState;
  onError: (message: string | undefined) => void;
}>;

/** 従業員が1人もいない時の画面。試しのデータを読み込むか、空で始めるかを選ぶ。AC-K01 */
export function StartPanel({ state, onError }: Props) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { record, fieldProps } = useFieldErrors();

  const loadSample = async () =>
    onError(
      await state.runAsync(() =>
        loadTestData(state.store, state.dependencies.now()),
      ),
    );

  const startEmpty = async (event: React.FormEvent) => {
    event.preventDefault();
    onError(
      await state.runAsync(
        () => createFirstAdmin(state.dependencies, { id, name, password }),
        record(),
      ),
    );
  };

  return (
    <section aria-labelledby="start-heading">
      <h2 id="start-heading">はじめに</h2>
      <p>まだ従業員がいません。どちらかを選んでください。</p>
      <h3>試しのデータで始める</h3>
      <p>
        架空の会社「試験株式会社」の11人と、2026年12月の勤怠が入ります。全員のパスワードは「kynt-demo」です。
      </p>
      <button type="button" onClick={() => void loadSample()}>
        試しのデータを読み込む
      </button>
      <h3>空で始める</h3>
      <p>最初のシステム管理者を作ります。従業員はその後で登録します。</p>
      <form onSubmit={(event) => void startEmpty(event)}>
        <label>
          管理者の番号（必須）
          <input
            value={id}
            aria-required="true"
            onChange={(event) => setId(event.target.value)}
            {...fieldProps("id")}
          />
        </label>
        <label>
          管理者の氏名（必須）
          <input
            value={name}
            aria-required="true"
            onChange={(event) => setName(event.target.value)}
            {...fieldProps("name")}
          />
        </label>
        <label>
          管理者のパスワード（必須、{minimumPasswordLength}文字以上）
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            aria-required="true"
            onChange={(event) => setPassword(event.target.value)}
            {...fieldProps("password")}
          />
        </label>
        <button type="submit">空で始める</button>
      </form>
    </section>
  );
}
