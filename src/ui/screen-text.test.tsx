import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryStore } from "../data/memory/memory-store";
import { testPassword } from "../demo/test-data";
import { App } from "./App";

/**
 * 1画面の説明の文字の量。表の外の文（p）の文字数を、タブごとに数える。閉じた details の中は数えない
 * PURE の4回目（docs/references/pure-scorecard.md）で決めた、情報量の多さを測る物差し。AC-K80
 */
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-15T10:00:00+09:00"),
  });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function loginWithDemo(id: string) {
  render(<App store={createMemoryStore()} />);
  fireEvent.click(
    screen.getByRole("button", { name: "試しのデータを読み込む" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeNull(),
  );
  fireEvent.change(screen.getByLabelText("従業員番号"), {
    target: { value: id },
  });
  fireEvent.change(screen.getByLabelText("パスワード"), {
    target: { value: testPassword },
  });
  fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
  await screen.findByRole("button", { name: "ログアウト" });
}

const insideClosedDetails = (element: Element) => {
  const details = element.closest("details");
  return details !== null && !details.open;
};

/** 開いているタブの、表の外の文の文字数。空白は数えない */
function screenTextLength(root: Element) {
  return Array.from(root.querySelectorAll("main p"))
    .filter(
      (p) =>
        !p.closest("table") &&
        // 切り替えの先など、いま出していない所は数えない
        !p.closest("[hidden]") &&
        !insideClosedDetails(p),
    )
    .reduce((n, p) => n + (p.textContent ?? "").replace(/\s/g, "").length, 0);
}

/**
 * タブごとの説明の文字の上限。2026-12-26 に測った今の値で、これより増やさない。減らした時は、この値も下げる
 * 増やす時は、その文が毎回読む必要があるか（法令の説明、警告）を確かめてから、PR で上限を変える
 */
const limits: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  E004: { 打刻: 207, 申請: 149, 勤務表: 138, パスワード: 112, 休暇: 100 },
  E008: {
    "36協定": 308,
    状況: 122,
    申請: 219,
    打刻: 170,
    勤務表: 150,
    パスワード: 115,
    休暇: 103,
    シフト: 96,
    承認: 90,
  },
  E002: {
    会社のルール: 131,
    "36協定": 460,
    休暇: 312,
    締めと出力: 272,
    パスワード: 219,
    状況: 125,
    従業員: 151,
    勤務形態: 205,
    申請: 222,
    打刻: 173,
    勤務表: 152,
    シフト: 99,
    承認: 93,
  },
};

/** 画面の中の切り替えの先の上限。人によらない */
const viewLimits: Readonly<Record<string, number>> = {
  "締めと出力／割増の分": 145,
  "締めと出力／取り込みと設定": 217,
  "会社のルール／休暇の種類": 147,
  "会社のルール／休息と承認": 155,
  "会社のルール／勤務先": 126,
  "会社のルール／設定ファイル": 107,
  "状況／気をつけること": 103,
  "状況／締め": 63,
  "状況／所属ごと": 63,
};

const roles = [
  ["E004", "従業員"],
  ["E008", "上長"],
  ["E002", "人事・労務"],
] as const;

describe("1画面の説明の文字の量", () => {
  it.each(roles)(
    "AC-K80 %s（%s）のどのタブも、説明の文字が上限を超えない",
    async (id) => {
      await loginWithDemo(id);
      const nav = screen.getByRole("navigation", { name: "画面の切り替え" });
      const tabs = within(nav)
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") !== null)
        .map((b) => b.textContent ?? "");
      const limit = limits[id] ?? {};
      expect(tabs.sort()).toEqual(Object.keys(limit).sort());
      for (const name of tabs) {
        fireEvent.click(within(nav).getByRole("button", { name }));
        expect(
          screenTextLength(document.body),
          `${id} の「${name}」の説明の文字数`,
        ).toBeLessThanOrEqual(limit[name] ?? 0);
        // 画面の中の切り替えの先（締めと出力の「取り込みと設定」など）も、同じように数える
        for (const view of document.querySelectorAll(
          '.sub-tabs button[aria-pressed="false"]',
        )) {
          fireEvent.click(view);
          const key = `${name}／${view.textContent}`;
          expect(
            screenTextLength(document.body),
            `${id} の「${key}」の説明の文字数`,
          ).toBeLessThanOrEqual(viewLimits[key] ?? 0);
        }
      }
    },
  );
});

describe("長い説明の要約と「くわしく」", () => {
  // AC-K81 の対象のタブのどれも、長い説明は要約の一文と、閉じた「くわしく」に分かれている（D-076 の水平展開）
  it.each([
    "会社のルール",
    "36協定",
    "休暇",
    "締めと出力",
    "状況",
    "パスワード",
    "従業員",
  ])(
    "AC-K81 人事・労務の%sのタブで、長い説明は要約の一文と、閉じた「くわしく」に分かれている",
    async (name) => {
      await loginWithDemo("E002");
      const nav = screen.getByRole("navigation", { name: "画面の切り替え" });
      fireEvent.click(within(nav).getByRole("button", { name }));
      // 締めと出力の長い説明は、めったに変えない設定の側にある（AC-G24）
      if (name === "締めと出力")
        fireEvent.click(screen.getByRole("button", { name: "取り込みと設定" }));
      if (name === "状況")
        fireEvent.click(screen.getByRole("button", { name: "気をつけること" }));
      const mores = [
        ...document.querySelectorAll<HTMLDetailsElement>("details.hint-more"),
      ];
      expect(mores.length, name).toBeGreaterThan(0);
      for (const more of mores) {
        expect(more.open).toBe(false);
        expect(more.previousElementSibling?.matches("p.hint")).toBe(true);
        expect(more.querySelector("summary")?.textContent).toBe("くわしく");
      }
    },
  );

  it("AC-K81 人事・労務の休暇のタブで、長い説明は要約の一文だけが見え、くわしい説明と条文は「くわしく」を開くと読める", async () => {
    await loginWithDemo("E002");
    const nav = screen.getByRole("navigation", { name: "画面の切り替え" });
    fireEvent.click(within(nav).getByRole("button", { name: "休暇" }));
    const summary = screen.getByText(
      /^基準日の前の1年（最初は入社から6か月）の全労働日と出勤した日を入れます。/,
    );
    expect(insideClosedDetails(summary)).toBe(false);
    const detail = screen.getByText(/^業務上の傷病の休業、育児休業/);
    expect(insideClosedDetails(detail)).toBe(true);
    const details = detail.closest("details") as HTMLDetailsElement;
    fireEvent.click(within(details).getByText("くわしく"));
    details.open = true;
    expect(insideClosedDetails(detail)).toBe(false);
  });
});
