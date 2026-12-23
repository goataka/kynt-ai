import { isDateText } from "./business-date";
import { addDays } from "./calendar";
import { addMonths } from "./leave";

/**
 * 有期の労働契約。通算の始まりの日、今の契約の満了日、更新の回数を持つ。
 * 雇い止めの予告（満了の30日前まで）が要る人と、無期の契約への転換を申し込める人を見分ける。
 * 根拠：有期労働契約の締結、更新、雇止め等に関する基準（平成15年厚生労働省告示第357号、令和5年厚生労働省告示第114号で改正）第2条、労働契約法第18条。要件 E-14、AC-E39、L-62
 */
export type FixedTermContract = Readonly<{
  /** 同じ会社との有期の契約を通算する始まりの日。空白の期間で通算が途切れた時は、その後の最初の契約の始まりの日 */
  since: string;
  /** 今の契約の満了日 */
  until: string;
  /** 今までに更新した回数 */
  renewals: number;
  /** 更新しないことを、契約の時に明示した。雇い止めの予告は要らない */
  noRenewalStated?: boolean | undefined;
}>;

/** 雇い止めの予告の期限は、満了の30日前 */
export const nonRenewalNoticeDays = 30;
/** 予告が要る更新の回数 */
export const renewalsNeedingNotice = 3;
/** 知らせを出し始めるのは、満了の60日前から */
export const contractNoticeLeadDays = 60;
/** 無期への転換は、通算の契約期間が5年を超えた時 */
export const conversionYears = 5;
/** 労働契約法第18条の施行日。この日以後に始まった契約（更新を含む）から通算する。これより前の始まりの日は、この日として数える（今の日付では、この日以後の最初の契約の始まりの日と結果が変わらない） */
export const conversionRuleStart = "2013-04-01";

/** 入力の問題。無い時は undefined */
export function fixedTermContractProblemOf(
  contract: FixedTermContract | undefined,
): string | undefined {
  if (contract === undefined) return undefined;
  if (!isDateText(contract.since) || !isDateText(contract.until)) {
    return "有期の契約の通算の始まりの日と満了日は、年-月-日で入れてください。";
  }
  if (contract.until < contract.since) {
    return "有期の契約の満了日は、通算の始まりの日より後にしてください。";
  }
  if (!Number.isInteger(contract.renewals) || contract.renewals < 0) {
    return "有期の契約の更新の回数は、0以上の整数で入れてください。";
  }
  return undefined;
}

/** 雇い止めの予告が要るか。3回以上更新したか、満了の時に1年を超えて働いている人。更新しないと明示した契約は要らない */
export const needsNonRenewalNotice = (contract: FixedTermContract) =>
  contract.noRenewalStated !== true &&
  (contract.renewals >= renewalsNeedingNotice ||
    contract.until >= addMonths(contract.since, 12));

/** 雇い止めの予告の期限。満了日の30日前 */
export const nonRenewalNoticeDeadline = (contract: FixedTermContract) =>
  addDays(contract.until, -nonRenewalNoticeDays);

/** 無期の契約への転換を申し込めるか。施行日より後の通算の契約期間が、今の契約の満了日までで5年を超える */
export function canApplyForConversion(contract: FixedTermContract) {
  const start =
    contract.since < conversionRuleStart ? conversionRuleStart : contract.since;
  return contract.until >= addMonths(start, conversionYears * 12);
}

/** 知らせを出す時期か。満了の60日前から満了日まで */
export const isContractNoticeDue = (
  contract: FixedTermContract,
  today: string,
) =>
  today <= contract.until &&
  today >= addDays(contract.until, -contractNoticeLeadDays);

/** 監査ログの説明 */
export const describeFixedTermContract = (
  contract: FixedTermContract | undefined,
) =>
  contract === undefined
    ? "なし"
    : `${contract.since}から通算、${contract.until}に満了、更新${contract.renewals}回${contract.noRenewalStated === true ? "、更新しないと明示" : ""}`;
