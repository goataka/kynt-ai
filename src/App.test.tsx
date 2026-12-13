import { render, screen } from "@testing-library/react";
import { App } from "./App";

describe("App", () => {
  it("製品名と実証版であることを表示する", () => {
    render(<App />);

    const heading = screen.getByRole("heading", { name: "kynt-ai 勤怠管理" });

    expect(heading).toBeTruthy();
    expect(screen.getByText(/実証版です/)).toBeTruthy();
  });
});
