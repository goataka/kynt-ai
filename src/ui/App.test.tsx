import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryStore } from "../data/memory/memory-store";
import { App } from "./App";

function renderWithDemoData() {
  render(<App store={createMemoryStore()} />);
  fireEvent.click(
    screen.getByRole("button", { name: "試しのデータを読み込む" }),
  );
}

describe("App", () => {
  it("データが無い時は、試しのデータを読み込むボタンだけを出す", () => {
    render(<App store={createMemoryStore()} />);

    expect(
      screen.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "出勤" })).toBeNull();
  });

  it("出勤を押すと、今日の打刻に出て、出勤のボタンが押せなくなる", () => {
    renderWithDemoData();

    fireEvent.click(screen.getByRole("button", { name: "出勤" }));

    const todays = screen.getByRole("list", { name: "今日の打刻" });
    expect(within(todays).getByText(/出勤（出社）/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "出勤" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("システム管理者に切り替えると、データ管理の画面を開ける", () => {
    renderWithDemoData();
    expect(screen.queryByRole("button", { name: "データ管理" })).toBeNull();

    fireEvent.change(screen.getByLabelText("使う人"), {
      target: { value: "demo-admin" },
    });

    expect(screen.getByRole("button", { name: "データ管理" })).toBeTruthy();
  });
});

describe("申請と承認の画面", () => {
  const switchUser = (id: string) =>
    fireEvent.change(screen.getByLabelText("使う人"), {
      target: { value: id },
    });

  it("従業員が残業を申請すると、上長の承認のタブに件数が出て、承認できる", () => {
    renderWithDemoData();
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "締め" },
    });
    fireEvent.click(screen.getByRole("button", { name: "申請する" }));

    switchUser("demo-manager");
    fireEvent.click(screen.getByRole("button", { name: "承認（1件）" }));
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));

    expect(screen.getByText("承認待ちの申請はありません。")).toBeTruthy();
    switchUser("demo-employee");
    fireEvent.click(screen.getByRole("button", { name: "申請" }));
    const mine = screen.getByRole("list", { name: "自分の申請" });
    expect(within(mine).getByText(/残業：承認済み/)).toBeTruthy();
  });

  it("上長のいない従業員には承認のタブが出ない", () => {
    renderWithDemoData();

    expect(screen.queryByRole("button", { name: /^承認/ })).toBeNull();
  });
});
