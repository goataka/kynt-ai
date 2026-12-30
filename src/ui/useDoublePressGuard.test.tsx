import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { doublePressMs, useDoublePressGuard } from "./useDoublePressGuard";

/** 押すと先頭の人が消え、次の人のボタンが同じ所に来る一覧 */
function People() {
  useDoublePressGuard();
  const [people, setPeople] = useState(["A", "B", "C"]);
  return people.map((name) => (
    <button
      key={name}
      type="button"
      onClick={() => setPeople((list) => list.filter((n) => n !== name))}
    >
      {name}
    </button>
  ));
}

describe("AC-K104 続けて押した時の守り", () => {
  let now = 1000;
  beforeEach(() => {
    now = 1000;
    render(<People />);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const press = (name: string, more: MouseEventInit = {}) => {
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: 50,
      clientY: 50,
      ...more,
    });
    Object.defineProperty(event, "timeStamp", { value: now });
    fireEvent(screen.getByRole("button", { name }), event);
  };
  const names = () => screen.queryAllByRole("button").map((b) => b.textContent);

  it("同じ所をすぐにもう一度押しても、来たばかりの別のボタンは動かない", () => {
    press("A");
    now += 100;
    press("B");
    // 3回目も、1回目から続けて押したものとして止める
    now += 100;
    press("B", { clientX: 53, clientY: 48 });
    expect(names()).toEqual(["B", "C"]);
  });

  it("続けて押している間は、1回目から時間がたっても止め続ける", () => {
    press("A");
    for (let count = 0; count < 4; count += 1) {
      now += 300;
      press("B");
    }
    expect(names()).toEqual(["B", "C"]);
    now += doublePressMs;
    press("B");
    expect(names()).toEqual(["C"]);
  });

  it("間を置いた時、別の所を押した時、キーボードで押した時は、いつもどおり動く", () => {
    press("A");
    now += doublePressMs;
    press("B");
    expect(names()).toEqual(["C"]);
    now += 100;
    press("C", { clientY: 90 });
    expect(names()).toEqual([]);
  });

  it("間に、ファイルを選ぶなどの別の操作をした時は止めない", () => {
    press("A");
    now += 100;
    fireEvent(document.body, new Event("change", { bubbles: true }));
    press("B");
    expect(names()).toEqual(["C"]);
  });

  it("キーボードは、位置を持たないので止めない", () => {
    press("A", { detail: 0, clientX: 0, clientY: 0 });
    press("B", { detail: 0, clientX: 0, clientY: 0 });
    expect(names()).toEqual(["C"]);
  });
});
