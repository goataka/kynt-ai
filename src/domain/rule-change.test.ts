import { changeNoteText, isRuleChange } from "./rule-change";

describe("会社のルールの変更の理由と承認", () => {
  it("AC-I07 理由と承認を1つの文にする。どちらも空なら残さない", () => {
    expect(changeNoteText({ reason: " 繁忙期 ", approval: " 決裁 " })).toBe(
      "繁忙期（承認：決裁）",
    );
    expect(changeNoteText({ reason: "繁忙期" })).toBe("繁忙期");
    expect(changeNoteText({ approval: "決裁" })).toBe("承認：決裁");
    expect(changeNoteText({ reason: " ", approval: "" })).toBeUndefined();
    expect(changeNoteText(undefined)).toBeUndefined();
  });

  it("AC-I07 会社のルールの変更に当たる操作だけを選ぶ", () => {
    expect(isRuleChange("overtimeAgreementChanged")).toBe(true);
    expect(isRuleChange("workStyle.update")).toBe(true);
    expect(isRuleChange("punch")).toBe(false);
  });
});
