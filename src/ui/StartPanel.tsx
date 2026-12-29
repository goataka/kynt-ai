import { useState } from "react";
import { loadTestData } from "../demo/test-data";
import {
  createFirstAdmin,
  login,
  loginUnrecordedMessage,
  minimumPasswordLength,
} from "../usecases/auth";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";

type Props = Readonly<{
  state: AppState;
  onError: (message: string | undefined) => void;
  /** 試しのデータを読み込めた時 */
  onDemoLoaded: () => void;
  /** 会社と最初の管理者を登録し、その管理者でログインできた時 */
  onStarted: (employeeId: string) => void;
}>;

/**
 * 従業員が1人もいない時の画面。試しのデータを読み込むか、会社と最初の管理者を登録して自社で始めるかを選ぶ。AC-K01、AC-K33
 * 初めて使う会社の担当者が、試しのデータを入れずに、自社の設定を始められるようにする
 */
export function StartPanel({ state, onError, onDemoLoaded, onStarted }: Props) {
  const [companyName, setCompanyName] = useState("");
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { record, fieldProps } = useFieldErrors();

  const loadSample = async () => {
    const failure = await state.runAsync(() =>
      loadTestData(state.store, state.dependencies.now()),
    );
    onError(failure);
    if (failure === undefined) onDemoLoaded();
  };

  const startEmpty = async (event: React.FormEvent) => {
    event.preventDefault();
    // 登録に続けてログインする。決めたばかりの番号とパスワードを、もう一度入れなくてよいようにする。AC-K97
    let signedIn: Awaited<ReturnType<typeof login>> | undefined;
    const failure = await state.runAsync(async () => {
      await createFirstAdmin(state.dependencies, {
        companyName,
        id,
        name,
        password,
      });
      signedIn = await login(state.dependencies, id.trim(), password);
    }, record());
    if (signedIn) onStarted(signedIn.employee.id);
    onError(
      failure ??
        (signedIn?.recorded === false ? loginUnrecordedMessage : undefined),
    );
  };

  return (
    <section aria-labelledby="start-heading">
      <h2 id="start-heading">はじめに</h2>
      <p>まだ従業員がいません。どちらかを選んでください。</p>
      {/* 広い画面では2つの選び方を横に並べ、下のログインの欄が画面の外へ押し出されないようにする */}
      <div className="start-choices">
        <div>
          <h3>試しのデータで始める</h3>
          <p>
            架空の会社「サンプル商事株式会社」の31人（経営、人事、営業、管理、開発、店舗）と、読み込んだ月の勤怠が入ります。読み込んだ後は、役割を選ぶだけで入れます。全員のパスワードは「kynt-demo」です。
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => void loadSample()}
          >
            試しのデータを読み込む
          </button>
        </div>
        <div>
          <h3>自社で始める</h3>
          <p>会社の名前と、最初のシステム管理者を登録します。</p>
          <p className="hint">
            会社の名前と管理者は、架空のもの（例：架空商事、管理
            太郎）で試してください。
          </p>
          <form onSubmit={(event) => void startEmpty(event)}>
            <label>
              会社の名前（必須）
              <input
                value={companyName}
                aria-required="true"
                autoComplete="organization"
                onChange={(event) => setCompanyName(event.target.value)}
                {...fieldProps("companyName")}
              />
            </label>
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
            <button type="submit">登録して始める</button>
          </form>
        </div>
      </div>
      <p className="hint">
        試しのデータと自社のデータは、同じブラウザに一緒には置けず、どちらか一方になります。試しのデータで始めた後に自社で始めるには、システム管理者がデータ管理のタブで「データを消して自社で始める」を押します。
      </p>
    </section>
  );
}
