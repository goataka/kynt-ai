import { fireEvent, render, screen } from "@testing-library/react";
import { StatusMessage, useStatusMessage } from "./StatusMessage";

function Saver() {
  const [status, setStatus] = useStatusMessage();
  return (
    <>
      <button type="button" onClick={() => setStatus("承認しました。")}>
        承認する
      </button>
      <button type="button" onClick={() => setStatus(undefined)}>
        消す
      </button>
      <StatusMessage shown={status} />
    </>
  );
}

describe("済んだことを知らせる欄", () => {
  it("AC-K31 同じ文を続けて出すと、中の文を置き換え、読み上げに知らせ直す", () => {
    render(<Saver />);
    const status = screen.getByRole("status");

    fireEvent.click(screen.getByRole("button", { name: "承認する" }));
    const first = status.firstElementChild;
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));

    expect(status.textContent).toBe("承認しました。");
    expect(status.firstElementChild).not.toBe(first);
  });

  it("AC-K31 文を消しても、欄は画面に残る", () => {
    render(<Saver />);
    fireEvent.click(screen.getByRole("button", { name: "承認する" }));

    fireEvent.click(screen.getByRole("button", { name: "消す" }));

    expect(screen.getByRole("status").textContent).toBe("");
  });
});
