import {
  checkCodeowners,
  checkHtml,
  checkWorkflow,
} from "./check-security.mjs";

const sha = "0123456789abcdef0123456789abcdef01234567";
const good = `name: CI
on:
  pull_request:
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${sha} # v7
        with:
          persist-credentials: false
      - uses: ./local-action
      - run: pnpm test
      - name: 複数行
        run: |
          echo "$TITLE"
        env:
          TITLE: \${{ github.event.pull_request.title }}
`;

describe("checkWorkflow", () => {
  it("規定どおりなら何も出さない", () => {
    expect(checkWorkflow("ci.yml", good)).toEqual([]);
  });

  it("SHAで固定していないアクションを見つける", () => {
    const text = good.replace(`actions/checkout@${sha}`, "actions/checkout@v7");
    expect(checkWorkflow("ci.yml", text)).toEqual([
      "ci.yml:10: アクションがSHAで固定されていない",
    ]);
  });

  it("permissions が無いことと pull_request_target を見つける", () => {
    const text = good
      .replace("permissions:\n  contents: read\n", "")
      .replace("pull_request:", "pull_request_target:");
    expect(checkWorkflow("ci.yml", text)).toEqual([
      "ci.yml: 先頭に permissions が無い",
      "ci.yml: pull_request_target を使っている",
    ]);
  });

  it("persist-credentials: false が無い checkout を見つける", () => {
    const text = good.replace(
      "        with:\n          persist-credentials: false\n",
      "",
    );
    expect(checkWorkflow("ci.yml", text)).toEqual([
      "ci.yml:10: checkout に persist-credentials: false が無い",
    ]);
  });

  it("run に外から来る値を直接書いたものを見つけ、env を通したものは見逃す", () => {
    const text = good.replace(
      'echo "$TITLE"',
      'echo "${{ github.event.pull_request.title }}"',
    );
    expect(checkWorkflow("ci.yml", text)).toEqual([
      "ci.yml:16: run に外から来る値を直接書いている",
    ]);
  });
});

describe("checkHtml", () => {
  const head = (extra = "") =>
    `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'"><meta name="robots" content="noindex, nofollow" />${extra}</head>`;

  it("CSP と noindex があり、外部の読み込みが無ければ何も出さない", () => {
    expect(
      checkHtml("index.html", head('<script src="/kynt-ai/assets/a.js">')),
    ).toEqual([]);
  });

  it("属性の中でエスケープされた CSP も読む", () => {
    const escaped = head().replace(/'/g, "&#39;");
    expect(checkHtml("index.html", escaped)).toEqual([]);
  });

  it("外部のスクリプトを見つける", () => {
    expect(
      checkHtml(
        "index.html",
        head('<script src="https://cdn.example.com/a.js">'),
      ),
    ).toEqual(["index.html: 外部のスクリプトや読み込みがある"]);
  });

  it("CSP と noindex が無いことを見つける", () => {
    expect(checkHtml("index.html", "<head></head>")).toEqual([
      "index.html: CSP が無い",
      "index.html: noindex が無い",
    ]);
  });
});

describe("checkCodeowners", () => {
  it("承認が要る2つの場所があれば何も出さない", () => {
    const text =
      "/docs/records/decisions/ @owner\n/.github/CODEOWNERS @owner\n";
    expect(checkCodeowners(text)).toEqual([]);
  });

  it("外された場所を見つける", () => {
    expect(checkCodeowners("/docs/records/decisions/ @owner\n")).toEqual([
      "CODEOWNERS: /.github/CODEOWNERS の承認者が無い",
    ]);
  });
});
