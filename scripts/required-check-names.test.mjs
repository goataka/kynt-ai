// 必須の確かめと同じ名前の仕事が、ほかのワークフローに無いかを確かめる
// GitHub のルールセットも、公開の基準のスクリプトも、確かめを名前だけで見分け、同じコミットの最新の結果を使う。
// 同じ名前の別の仕事があると、落ちた確かめを、関わりの無い成功で置き換えられる（不具合の記録 D-084）
import { readFileSync, readdirSync } from "node:fs";
import { requiredChecks } from "kynt-ai-team/scripts/check-head-checks.mjs";

const rulesets = readdirSync(".github/rulesets").map((file) =>
  JSON.parse(readFileSync(`.github/rulesets/${file}`, "utf8")),
);
const requiredNames = new Set([
  ...requiredChecks,
  ...rulesets.flatMap(({ rules }) =>
    rules.flatMap(
      ({ parameters }) =>
        parameters?.required_status_checks?.map(({ context }) => context) ?? [],
    ),
  ),
]);

/** ワークフローの仕事の、GitHub に出る名前。名前を書いていなければ、仕事の番号（id）が名前になる */
function jobNamesOf(text) {
  const [, jobs = ""] = text.split(/^jobs:$/m);
  return jobs
    .split(/^(?= {2}[\w-]+:$)/m)
    .filter((block) => /^ {2}[\w-]+:$/m.test(block))
    .map(
      (block) =>
        /^ {4}name: *["']?(.+?)["']? *$/m.exec(block)?.[1] ??
        /^ {2}([\w-]+):$/m.exec(block)[1],
    );
}

describe("D-084 必須の確かめの名前", () => {
  const files = readdirSync(".github/workflows").filter((f) =>
    /\.ya?ml$/.test(f),
  );
  const owners = (name) =>
    files.filter((file) =>
      jobNamesOf(readFileSync(`.github/workflows/${file}`, "utf8")).includes(
        name,
      ),
    );

  it("ルールセットと、公開の前の確かめで、必須の名前を読める", () => {
    expect([...requiredNames]).toEqual(
      expect.arrayContaining(["PRの記録", "check", "e2e", "gitleaks"]),
    );
  });

  // 「公開の判定」は、仕事でなく、公開の基準のワークフローがコミットに付ける印
  it.each([...requiredNames].filter((name) => name !== "公開の判定"))(
    "%s という名前の仕事は、1つのワークフローにだけある",
    (name) => {
      expect(owners(name)).toHaveLength(1);
    },
  );

  it("「公開の判定」と同じ名前の仕事は無い", () => {
    expect(owners("公開の判定")).toEqual([]);
  });

  // 取り消しの印は、後から別の動きで通っても、そのコミットに残る。リリースPRの先頭は main のコミットと同じなので、マージが止まる（D-085）
  it("main への push で動く必須の確かめは、次の push で取り消さない", () => {
    const cancelled = [...requiredNames].flatMap(owners).filter((file) => {
      const text = readFileSync(`.github/workflows/${file}`, "utf8");
      if (!/^ {2}push:\n {4}branches: \[main\]$/m.test(text)) return false;
      const group = /^concurrency:\n {2}group: (.+)$/m.exec(text)?.[1];
      return group !== undefined && !group.includes("github.sha");
    });
    expect(cancelled).toEqual([]);
  });
});
