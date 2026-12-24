import type { LeaveLedgerRow } from "../domain/leave";
import { ledgerAmountTexts } from "./LeavePanel";

const row = (values: Partial<LeaveLedgerRow>): LeaveLedgerRow => ({
  grant: { grantDate: "2025-10-01", days: 20, expiresOn: "2027-10-01" },
  periodEndsOn: "2026-10-01",
  taken: [],
  takenDays: 0,
  expiredDays: undefined,
  usedDays: 0,
  remainingDays: 20,
  ...values,
});

describe("管理簿の日数の欄（D-058 のレビュー）", () => {
  it("L-22 AC-E05 AC-E41 時間単位の年休で端が出た日数は、その人の1日の時間数で「何日と何時間」にする", () => {
    // 1日6時間の人が1時間の年休を取った
    expect(
      ledgerAmountTexts(
        row({ takenDays: 1 / 6, usedDays: 1 / 6, remainingDays: 20 - 1 / 6 }),
        6,
      ),
    ).toEqual({
      takenDays: "0日と1時間",
      usedDays: "0日と1時間",
      expiredDays: "",
      remainingDays: "19日と5時間",
    });
  });

  it("L-22 AC-E05 期限が来た付与は、時効で消えた日数も同じ形で出す", () => {
    expect(
      ledgerAmountTexts(
        row({ usedDays: 19 + 7 / 8, expiredDays: 1 / 8, remainingDays: 0 }),
        8,
      ),
    ).toMatchObject({
      usedDays: "19日と7時間",
      expiredDays: "0日と1時間",
      remainingDays: "0日",
    });
  });
});
