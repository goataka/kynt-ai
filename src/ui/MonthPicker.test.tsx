import { fireEvent, render, screen } from "@testing-library/react";
import { MonthPicker, monthLabelOf } from "./MonthPicker";

describe("月を選ぶ欄", () => {
  it("T-3 選んだ月を、ブラウザの言葉の設定によらず日本語で出す", () => {
    expect(monthLabelOf("2026-12")).toBe("2026年12月");
    expect(monthLabelOf("2027-01")).toBe("2027年1月");
  });

  it("T-3 前の月と次の月のボタンで、年をまたいで1か月ずつ動かす", () => {
    const onChange = vi.fn();
    render(<MonthPicker label="月" value="2026-12" onChange={onChange} />);
    expect(screen.getByText("2026年12月")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "次の月" }));
    fireEvent.click(screen.getByRole("button", { name: "前の月" }));
    expect(onChange.mock.calls).toEqual([["2027-01"], ["2026-11"]]);
    expect(screen.getByLabelText("月", { exact: true })).toBeTruthy();
  });
});
