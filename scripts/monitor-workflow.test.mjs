// 毎日の見張り（.github/workflows/monitor.yml）が、落ちた時に知らせる形になっているかを確かめる
// 見張りそのものは公開中の画面に対して動くので、PRでは中身の形を確かめる
import { readFileSync } from "node:fs";

const workflow = readFileSync(".github/workflows/monitor.yml", "utf8");

describe("AC-K29 毎日の見張りと、落ちた時の知らせ", () => {
  it("毎日決まった時刻に動き、手動でも動かせる", () => {
    expect(workflow).toMatch(
      /schedule:\s*\n\s*#[^\n]*\n\s*- cron: "\d+ \d+ \* \* \*"/,
    );
    expect(workflow).toContain("workflow_dispatch:");
  });

  it("公開中の画面を開いて主な流れを確かめる", () => {
    expect(workflow).toContain(
      "E2E_BASE_URL: https://goataka.github.io/kynt-ai/",
    );
  });

  it("落ちた時は「監視:」で始まる Issue を開き、開いたままならコメントで足す", () => {
    expect(workflow).toContain('title="監視: ');
    expect(workflow).toMatch(
      /if \[ -n "\$open" \]; then\s*\n\s*gh issue comment "\$open"/,
    );
    expect(workflow).toMatch(/else\s*\n\s*gh issue create --title "\$title"/);
  });

  it("戻った時は、開いている監視の Issue を閉じる", () => {
    expect(workflow).toMatch(
      /if \[ "\$RESULT" = "success" \]; then[\s\S]*?gh issue close "\$open"/,
    );
  });
});
