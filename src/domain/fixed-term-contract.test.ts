import { describe, expect, it } from "vitest";
import {
  canApplyForConversion,
  describeFixedTermContract,
  fixedTermContractProblemOf,
  isContractNoticeDue,
  needsNonRenewalNotice,
  nonRenewalNoticeDeadline,
} from "./fixed-term-contract";

const contract = { since: "2026-04-01", until: "2027-03-31", renewals: 0 };

describe("L-62 AC-E39 有期の契約", () => {
  it("L-62 AC-E39 3回以上更新したか、満了の時に1年を超えて働いている人は、雇い止めの予告が要る", () => {
    expect(needsNonRenewalNotice(contract)).toBe(false);
    expect(needsNonRenewalNotice({ ...contract, until: "2027-04-01" })).toBe(
      true,
    );
    expect(needsNonRenewalNotice({ ...contract, renewals: 2 })).toBe(false);
    expect(needsNonRenewalNotice({ ...contract, renewals: 3 })).toBe(true);
  });

  it("L-62 AC-E39 更新しないと明示した契約は、雇い止めの予告が要らない", () => {
    expect(
      needsNonRenewalNotice({
        ...contract,
        renewals: 3,
        noRenewalStated: true,
      }),
    ).toBe(false);
  });

  it("L-62 AC-E39 予告の期限は満了日の30日前、知らせは満了の60日前から満了日まで", () => {
    expect(nonRenewalNoticeDeadline(contract)).toBe("2027-03-01");
    expect(isContractNoticeDue(contract, "2027-01-29")).toBe(false);
    expect(isContractNoticeDue(contract, "2027-01-30")).toBe(true);
    expect(isContractNoticeDue(contract, "2027-03-31")).toBe(true);
    expect(isContractNoticeDue(contract, "2027-04-01")).toBe(false);
  });

  it("L-62 AC-E39 通算の契約期間が今の契約の満了日までで5年を超えると、無期への転換を申し込める", () => {
    const fiveYears = { since: "2022-04-01", until: "2027-03-31", renewals: 4 };
    expect(canApplyForConversion(fiveYears)).toBe(false);
    expect(canApplyForConversion({ ...fiveYears, until: "2027-04-01" })).toBe(
      true,
    );
  });

  it("L-62 AC-E39 2013年4月1日より前の契約の期間は、通算に入れない", () => {
    expect(
      canApplyForConversion({
        since: "2010-04-01",
        until: "2018-03-31",
        renewals: 7,
      }),
    ).toBe(false);
    expect(
      canApplyForConversion({
        since: "2010-04-01",
        until: "2018-04-01",
        renewals: 7,
      }),
    ).toBe(true);
  });

  it("L-62 AC-E39 正しくない入力を断る", () => {
    expect(fixedTermContractProblemOf(undefined)).toBeUndefined();
    expect(fixedTermContractProblemOf(contract)).toBeUndefined();
    expect(fixedTermContractProblemOf({ ...contract, since: "" })).toMatch(
      "年-月-日",
    );
    expect(
      fixedTermContractProblemOf({ ...contract, until: "2026-03-31" }),
    ).toMatch("後に");
    expect(fixedTermContractProblemOf({ ...contract, renewals: -1 })).toMatch(
      "0以上",
    );
  });

  it("L-62 AC-E39 監査ログに通算の始まり、満了日、更新の回数を残す", () => {
    expect(describeFixedTermContract(undefined)).toBe("なし");
    expect(describeFixedTermContract({ ...contract, renewals: 3 })).toBe(
      "2026-04-01から通算、2027-03-31に満了、更新3回",
    );
  });
});
