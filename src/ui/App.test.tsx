import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryStore } from "../data/memory/memory-store";
import { testPassword } from "../demo/test-data";
import { App } from "./App";

async function loginAs(id: string, password = testPassword) {
  fireEvent.change(screen.getByLabelText("番号"), { target: { value: id } });
  fireEvent.change(screen.getByLabelText("パスワード"), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
  await screen.findByRole("button", { name: "ログアウト" });
}

function logoutNow() {
  fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
}

async function switchUser(id: string) {
  logoutNow();
  await loginAs(id);
}

async function loadDemo() {
  fireEvent.click(
    screen.getByRole("button", { name: "試しのデータを読み込む" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeNull(),
  );
}

/** 試しのデータで12月の打刻が無い、監査の従業員。上長は E001 */
async function renderWithDemoData(id = "E010") {
  render(<App store={createMemoryStore()} />);
  await loadDemo();
  await loginAs(id);
}

describe("App", () => {
  it("AC-K01 空で始めると、最初のシステム管理者でログインできる", async () => {
    render(<App store={createMemoryStore()} />);
    fireEvent.change(screen.getByLabelText("管理者の番号"), {
      target: { value: "A001" },
    });
    fireEvent.change(screen.getByLabelText("管理者の氏名"), {
      target: { value: "試し 管理" },
    });
    fireEvent.change(screen.getByLabelText(/管理者のパスワード/), {
      target: { value: "kanri-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "空で始める" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "空で始める" })).toBeNull(),
    );

    await loginAs("A001", "kanri-2026");

    expect(screen.getByRole("button", { name: "データ管理" })).toBeTruthy();
  });

  it("AC-K01 データが無い時は、試しのデータか空で始めるかを選べる", () => {
    render(<App store={createMemoryStore()} />);

    expect(
      screen.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "空で始める" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("パスワードが違うとログインできず、理由を出す", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    fireEvent.change(screen.getByLabelText("番号"), {
      target: { value: "E010" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "番号かパスワードが違います。",
    );
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("パスワードを変えると、ログアウトの後は新しいパスワードで入る", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "パスワード" }));
    fireEvent.change(screen.getByLabelText("今のパスワード"), {
      target: { value: testPassword },
    });
    fireEvent.change(screen.getByLabelText(/新しいパスワード/), {
      target: { value: "kinmu-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変える" }));
    await screen.findByText("パスワードを変えました。");

    logoutNow();
    await loginAs("E010", "kinmu-2026");

    expect(screen.getByRole("button", { name: "出勤" })).toBeTruthy();
  });

  it("出勤を押すと、今日の打刻に出て、出勤のボタンが押せなくなる", async () => {
    await renderWithDemoData();

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    const todays = screen.getByRole("list", { name: "今日の打刻" });
    expect(within(todays).getByText(/出勤（出社）/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "出勤" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("システム管理者でログインすると、データ管理の画面を開ける", async () => {
    await renderWithDemoData();
    expect(screen.queryByRole("button", { name: "データ管理" })).toBeNull();

    await switchUser("E001");

    expect(screen.getByRole("button", { name: "データ管理" })).toBeTruthy();
  });
});

describe("申請と承認の画面", () => {
  it("従業員が残業を申請すると、上長の承認のタブに件数が出て、承認できる", async () => {
    await renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    await switchUser("E001");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));

    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
    await switchUser("E010");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(within(mine).getByText(/残業：承認済み/)).toBeTruthy();
  });

  it("上長のいない従業員には承認のタブが出ない", async () => {
    await renderWithDemoData();

    expect(screen.queryByRole("button", { name: /^承認/ })).toBeNull();
  });
});
