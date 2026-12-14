import { RequestRuleError } from "../usecases/requests";
import { withField, withFields } from "../usecases/input-field";
import {
  failureOf,
  isAppStorageKey,
  unexpectedErrorMessage,
} from "./useAppState";

describe("画面に出す誤りの文（使いやすさの見直し2）", () => {
  afterEach(() => vi.restoreAllMocks());

  it("AC-K11 入力の項目が付いた誤りは、文と項目の名前を返す", () => {
    expect(
      failureOf(
        withField(new RequestRuleError("理由を入れてください。"), "reason"),
      ),
    ).toEqual({ message: "理由を入れてください。", fields: ["reason"] });
  });

  it("AC-K11 複数の欄の誤りは、重ならない全ての項目の名前を返す", () => {
    expect(
      failureOf(
        withFields(new Error("氏名を入れてください。"), [
          "name",
          "hireDate",
          "name",
        ]),
      ),
    ).toEqual({
      message: "氏名を入れてください。",
      fields: ["name", "hireDate"],
    });
  });

  it("AC-K12 K-05 ブラウザの英語の誤りやコードの名前は出さず、日本語の文にする", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const errors: unknown[] = [
      new TypeError("Cannot read properties of undefined (reading 'id')"),
      new SyntaxError("Unexpected token < in JSON at position 0"),
      new DOMException("The operation failed.", "OperationError"),
      "something broke",
    ];
    for (const error of errors) {
      expect(failureOf(error)).toEqual({
        message: unexpectedErrorMessage,
        fields: [],
      });
    }
    expect(unexpectedErrorMessage).not.toMatch(/[A-Za-z]/);
  });

  it("AC-K12 K-05 思わぬ誤りの文は、変更を元に戻したことと、開き直して試すことを伝える", () => {
    expect(unexpectedErrorMessage).toContain("この操作の変更は元に戻しました");
    expect(unexpectedErrorMessage).toContain(
      "画面を開き直して、もう一度試してください",
    );
  });

  it("このシステムの誤りの文は、そのまま出す", () => {
    expect(failureOf(new Error("JSONに足りないデータがあります。"))).toEqual({
      message: "JSONに足りないデータがあります。",
      fields: [],
    });
  });
});

describe("ほかのタブの変更", () => {
  it("AC-K21 このアプリの保存のキーと、すべて消した時だけを、読み直す合図にする", () => {
    expect(isAppStorageKey("kynt-ai:v3:punches")).toBe(true);
    expect(isAppStorageKey(null)).toBe(true);
    expect(isAppStorageKey("other-app:settings")).toBe(false);
  });
});
