// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenTimesheetContext, PersonTimesheet } from "./PersonTimesheet";

afterEach(cleanup);

describe("人の名前から勤務表を開くボタン", () => {
  const renderName = (visible: boolean) => {
    const open = vi.fn();
    render(
      <OpenTimesheetContext.Provider value={{ canOpen: () => visible, open }}>
        <PersonTimesheet employeeId="E004" month="2026-12">
          田中 翔太
        </PersonTimesheet>
      </OpenTimesheetContext.Provider>,
    );
    return open;
  };

  it("AC-K91 勤務表を見られる人には、押すとその人とその月を開くボタンで出す", () => {
    const open = renderName(true);
    fireEvent.click(screen.getByRole("button", { name: "田中 翔太" }));
    expect(open).toHaveBeenCalledWith({
      employeeId: "E004",
      month: "2026-12",
      button: screen.getByRole("button", { name: "田中 翔太" }),
    });
  });

  it("AC-K91 勤務表を見られない人には、押せない文字で出す", () => {
    renderName(false);
    expect(screen.getByText("田中 翔太")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
