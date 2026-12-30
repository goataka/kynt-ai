import { describe, expect, it } from "vitest";
import {
  isNextVersion,
  notesWithVersion,
  pageWithVersion,
  parseSummary,
} from "./release-version.mjs";

const text =
  "## 中身\n\n直しを足しました\n\n## 知らせ\n\n- **a**：b\n- **c**：d\n\n## 版の説明\n\n一覧 <b>\n\n## 楽になること\n\n楽 & 早い\n";
const summary = parseSummary(text);

describe("版を付ける", () => {
  it("要約の節が足りないか、形が違えば止まる", () => {
    expect(summary.知らせ).toBe("- **a**：b\n- **c**：d");
    expect(() => parseSummary(text.replace("## 中身", "## なか"))).toThrow(
      "中身",
    );
    expect(() => parseSummary(text.replace("楽 & 早い", ""))).toThrow("楽に");
    expect(() => parseSummary(text.replace("- **c**", "**c**"))).toThrow(
      "知らせ",
    );
    expect(() =>
      parseSummary(
        text.replace(
          "直しを足し",
          "[実証版 第12版](#実証版-第12版)に、直しを足し",
        ),
      ),
    ).toThrow("リンク");
    expect(() => parseSummary(text.replace("一覧 <b>", "一\n二"))).toThrow(
      "1つの段落",
    );
  });

  it("次の版だけを受ける", () => {
    expect(isNextVersion("0.10.0", "0.11.0")).toBe(true);
    expect(isNextVersion("0.10.0", "0.10.1")).toBe(true);
    expect(isNextVersion("0.10.0", "0.12.0")).toBe(false);
    expect(isNextVersion("0.10.0", "0.10.0")).toBe(false);
  });

  it("リリースノートに節と目次を足し、前の版の節は変えない", () => {
    const old = "## 実証版 第10版\n\n- **状態**：公開済み\n";
    const notes = `## 目次\n\n- [実証版 第10版](#実証版-第10版)\n\n${old}`;
    const next = notesWithVersion(notes, { version: "0.11.0", summary });
    expect(next).toContain(
      "- [実証版 第11版](#実証版-第11版)\n- [実証版 第10版](#実証版-第10版)\n",
    );
    expect(next).toContain(
      "- **中身**：[実証版 第10版](#実証版-第10版)に、直しを足しました\n",
    );
    expect(next.endsWith(`### 第11版で変えたこと\n\n${old}`)).toBe(true);
    expect(() =>
      notesWithVersion(next, { version: "0.11.0", summary }),
    ).toThrow("もうあります");
  });

  it("ページの版、見出し、説明を替え、文の記号を逃がす。探す所が無ければ止まる", () => {
    const page =
      '<div data-release="第10版">x</div><h2 id="current-heading">第10版の機能</h2><span data-version="0.10.0">0.10.0</span><p class="section-lead">前</p>';
    const options = { version: "0.11.0", previous: "0.10.0", summary };
    const next = pageWithVersion(page, options);
    expect(next.indexOf('data-release="第11版"')).toBeLessThan(
      next.indexOf('data-release="第10版"'),
    );
    expect(next).toContain("<dd>一覧 &lt;b&gt;</dd>");
    expect(next).toContain('id="current-heading">第11版の機能');
    expect(next).toContain('<span data-version="0.11.0">0.11.0</span>');
    expect(next).toContain('<p class="section-lead">楽 &amp; 早い</p>');
    expect(() => pageWithVersion("", options)).toThrow("リリース情報");
  });
});
