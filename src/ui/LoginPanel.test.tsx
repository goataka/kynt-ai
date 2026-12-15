import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoginPanel } from "./LoginPanel";
import type { AppState } from "./useAppState";

describe("ログインの画面の案内", () => {
  it("忘れた時の頼み先と、試しのアカウントの一覧へのリンクを出す", () => {
    // 送る前の案内だけを見るので、状態は使わない
    render(
      <LoginPanel
        state={{} as AppState}
        onLogin={() => undefined}
        onError={() => undefined}
      />,
    );
    expect(
      screen.getByText(/忘れた時は、システム管理者に再設定を頼んで/),
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: "試しのアカウントの一覧" });
    expect(link.getAttribute("href")).toBe("../#try");
  });
});
