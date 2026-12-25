import { readFileSync } from "node:fs";
import { loadTestData } from "../demo/test-data";
import { toBusinessDate } from "../domain/business-date";
import { createTestDependencies } from "../usecases/test-dependencies";
import { canOpen } from "./App";
import { Tab, tabLabels } from "./tabs";

/**
 * 紹介サイトの機能一覧の「試すなら」が、試しのデータでそのとおりに試せるかを確かめる（D-066）
 * 書いた人がいて、書いたタブがあり、その人がそのタブを開けること
 */
const page = readFileSync("public/about/features/index.html", "utf8");
const tries = [
  ...page.matchAll(/<h3>([^<]*)<\/h3>[\s\S]*?class="feature-try">([^<]*)</g),
].map(([, name, text = ""]) => ({
  name,
  // ログインする人は「の「」の前。「で E023 を開く」のような、開く相手は数えない
  ids: text.split("の「")[0]?.match(/E\d{3}/g) ?? [],
  label: text.match(/「([^」]+)」/)?.[1],
}));
const tabOf = (label: string | undefined) =>
  (Object.keys(tabLabels) as Tab[]).find((t) => tabLabels[t] === label);

describe("機能一覧の「試すなら」", () => {
  it("D-066 すべての項目に、試す人とタブがある", () => {
    expect(tries.length).toBeGreaterThan(40);
    for (const t of tries) {
      expect(t.ids.length, t.name).toBeGreaterThan(0);
      expect(tabOf(t.label), `${t.name}の「${t.label}」`).toBeDefined();
    }
  });

  it("D-066 書いた人が、試しのデータでそのタブを開ける", async () => {
    const now = "2026-12-20T00:00:00Z";
    const { dependencies, store } = createTestDependencies(now);
    await loadTestData(store, new Date(now));
    const employees = dependencies.repositories.employees.list();
    const today = toBusinessDate(new Date(now));
    const cannot = tries.flatMap((t) =>
      t.ids
        .filter((id) => {
          const user = employees.find((e) => e.id === id);
          const tab = tabOf(t.label);
          return !user || !tab || !canOpen(tab, user, employees, today);
        })
        .map((id) => `${t.name}：${id} の「${t.label}」`),
    );
    expect(cannot).toEqual([]);
  });

  it("D-066 リリース情報の「試すなら」も、書いた人がそのタブを開ける", async () => {
    const releases = readFileSync(
      "public/about/releases/index.html",
      "utf8",
    ).replace(/\s+/g, " ");
    const pairs = [...releases.matchAll(/試すなら[^<]*/g)].flatMap(([text]) =>
      [
        ...text.matchAll(
          /(E\d{3}(?: ?[とか] ?E\d{3})*) ?(?:の|でログインし、) ?「([^」]+)」/g,
        ),
      ]
        // 「18歳になる日」のような欄やボタンの名前は、タブではないので見ない
        .filter(([, , label]) => tabOf(label) !== undefined)
        .flatMap(([, ids = "", label]) =>
          (ids.match(/E\d{3}/g) ?? []).map((id) => ({ id, label, text })),
        ),
    );
    expect(pairs.length).toBeGreaterThan(50);
    const now = "2026-12-20T00:00:00Z";
    const { dependencies, store } = createTestDependencies(now);
    await loadTestData(store, new Date(now));
    const employees = dependencies.repositories.employees.list();
    const today = toBusinessDate(new Date(now));
    const cannot = pairs
      .filter(({ id, label }) => {
        const user = employees.find((e) => e.id === id);
        const tab = tabOf(label);
        return !user || !tab || !canOpen(tab, user, employees, today);
      })
      .map(
        ({ id, label, text }) => `${id} の「${label}」：${text.slice(0, 60)}`,
      );
    expect(cannot).toEqual([]);
  });
});
