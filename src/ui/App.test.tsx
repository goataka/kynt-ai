import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryStore } from "../data/memory/memory-store";
import { demoPassword } from "../demo/demo-data";
import { App } from "./App";

async function loginAs(id: string, password = demoPassword) {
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

async function renderWithDemoData(id = "demo-employee") {
  render(<App store={createMemoryStore()} />);
  await loadDemo();
  await loginAs(id);
}

describe("App", () => {
  it("データが無い時は、試しのデータを読み込むボタンとログインだけを出す", () => {
    render(<App store={createMemoryStore()} />);

    expect(
      screen.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("パスワードが違うとログインできず、理由を出す", async () => {
    render(<App store={createMemoryStore()} />);
    await loadDemo();
    fireEvent.change(screen.getByLabelText("番号"), {
      target: { value: "demo-employee" },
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
      target: { value: demoPassword },
    });
    fireEvent.change(screen.getByLabelText(/新しいパスワード/), {
      target: { value: "kinmu-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変える" }));
    await screen.findByText("パスワードを変えました。");

    logoutNow();
    await loginAs("demo-employee", "kinmu-2026");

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

    await switchUser("demo-admin");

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

    await switchUser("demo-manager");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));

    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
    await switchUser("demo-employee");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(within(mine).getByText(/残業：承認済み/)).toBeTruthy();
  });

  it("上長のいない従業員には承認のタブが出ない", async () => {
    await renderWithDemoData();

    expect(screen.queryByRole("button", { name: /^承認/ })).toBeNull();
  });
});
