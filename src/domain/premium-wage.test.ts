import { premiumAmountOf, premiumAmountsOf } from "./premium-wage";

describe("L-06 L-07 C-06 割増の分の金額", () => {
  it("AC-C27 1時間2,000円の人の時間外60時間、うち60時間超10時間、法定休日8時間、深夜2時間", () => {
    expect(
      premiumAmountsOf(2000, {
        overtime: 50 * 60,
        overSixtyHours: 10 * 60,
        legalHoliday: 8 * 60,
        night: 2 * 60,
      }),
    ).toEqual({
      overtime: 25_000,
      overSixtyHours: 10_000,
      legalHoliday: 5_600,
      night: 1_000,
      total: 41_600,
    });
  });

  it("AC-C28 時間外の深夜1時間は、時間外の2割5分と深夜の2割5分を足して5割になる", () => {
    const { total } = premiumAmountsOf(1000, {
      overtime: 60,
      overSixtyHours: 0,
      legalHoliday: 0,
      night: 60,
    });
    expect(total).toBe(500);
  });

  it("AC-C28 円未満は、50銭未満を切り捨て、50銭以上を切り上げる", () => {
    expect(premiumAmountOf(120, 25, 1)).toBe(1);
    expect(premiumAmountOf(119, 25, 1)).toBe(0);
    expect(premiumAmountOf(1001, 25, 1)).toBe(4);
  });
});
