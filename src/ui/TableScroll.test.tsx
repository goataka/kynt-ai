import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TableScroll } from "./TableScroll";

describe("表の枠", () => {
  it("AC-K13 列の多い表の枠は、名前の付いた範囲としてキーボードで移れる", () => {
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

    const region = screen.getByRole("region", { name: "従業員の一覧" });
    expect(region.tabIndex).toBe(0);
    expect(region.querySelector("table")).not.toBeNull();
  });
});
