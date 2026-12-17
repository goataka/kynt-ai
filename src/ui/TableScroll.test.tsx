import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TableScroll } from "./TableScroll";

function renderTable() {
  render(
    <TableScroll label="従業員の一覧">
      <table>
        <caption>従業員の一覧</caption>
        <tbody>
          <tr>
            <td>E001</td>
          </tr>
        </tbody>
      </table>
    </TableScroll>,
  );
  return screen.getByRole("region", { name: "従業員の一覧" });
}

describe("表の枠", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AC-K13 横にはみ出す表の枠は、名前の付いた範囲としてキーボードで移れる", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);

    const region = renderTable();

    expect(region.tabIndex).toBe(0);
    expect(region.querySelector("table")).not.toBeNull();
  });

  it("AC-K13 はみ出さない表の枠は、Tab の止まり先にしない", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);

    const region = renderTable();

    expect(region.hasAttribute("tabindex")).toBe(false);
  });
});
