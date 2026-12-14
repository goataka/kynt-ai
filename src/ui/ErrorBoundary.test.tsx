import { fireEvent, render, screen } from "@testing-library/react";
import { storageKey } from "../data/local-storage/local-storage-store";
import { ErrorBoundary } from "./ErrorBoundary";

function Broken(): never {
  throw new Error("思いがけない誤り");
}

describe("画面を出せない時", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("AC-K20 真っ白にせず、もう一度開く、書き出す、不具合の報告と、版と誤りの文を出す", () => {
    const reload = vi.fn();
    render(
      <ErrorBoundary storage={localStorage} reload={reload}>
        <Broken />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch("画面を出せませんでした");
    expect(alert.textContent).toMatch("思いがけない誤り");
    expect(alert.textContent).toMatch(/版 /);
    expect(
      screen.getByRole("link", { name: "不具合の報告" }).getAttribute("href"),
    ).toMatch("discussions/new?category=");
    fireEvent.click(screen.getByRole("button", { name: "もう一度開く" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("AC-K20 保存したデータを、データの扱いの仕組みを通さずにファイルに書き出す", async () => {
    localStorage.setItem(
      storageKey("employees"),
      JSON.stringify([{ id: "e1" }]),
    );
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:test");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    render(
      <ErrorBoundary
        storage={localStorage}
        now={() => new Date("2026-12-14T03:00:00Z")}
      >
        <Broken />
      </ErrorBoundary>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "保存したデータを書き出す" }),
    );

    expect(click).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const dump = JSON.parse(await blob.text()) as {
      collections: Record<string, unknown>;
    };
    expect(dump.collections.employees).toEqual([{ id: "e1" }]);
  });

  it("AC-K20 不具合が無い時は、そのまま中身を出す", () => {
    render(
      <ErrorBoundary storage={localStorage}>
        <p>中身</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText("中身")).toBeTruthy();
  });
});
