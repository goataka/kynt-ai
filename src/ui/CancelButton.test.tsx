import { fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { CancelButton } from "./CancelButton";

describe("編集をやめるボタン", () => {
  it("AC-K72 D-069 入力を変えていなければ1回で閉じ、変えた時は捨ててよいかを確かめてから閉じる", () => {
    const closed = vi.fn();
    const { rerender } = render(
      <CancelButton dirty={false} onCancel={closed} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(closed).toHaveBeenCalledTimes(1);

    rerender(<CancelButton dirty onCancel={closed} />);
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain(
      "変えた所があります",
    );
    fireEvent.click(screen.getByRole("button", { name: "編集を続ける" }));
    expect(closed).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    fireEvent.click(screen.getByRole("button", { name: "入力を捨てて閉じる" }));
    expect(closed).toHaveBeenCalledTimes(2);
  });
});

describe("日付の欄", () => {
  it("AC-K70 D-069 画面のすべての日付の欄に上限があり、年が4桁までになる", () => {
    const dir = "src/ui";
    const missing = readdirSync(dir)
      .filter((name) => name.endsWith(".tsx") && !name.includes(".test."))
      .flatMap((name) => {
        const lines = readFileSync(`${dir}/${name}`, "utf8").split("\n");
        return lines.flatMap((line, index) =>
          line.includes('type="date"') &&
          !lines.slice(index, index + 5).some((l) => l.includes("max="))
            ? [`${name}:${index + 1}`]
            : [],
        );
      });
    expect(missing).toEqual([]);
  });
});
