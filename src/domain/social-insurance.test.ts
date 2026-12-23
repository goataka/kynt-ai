import {
  isSocialInsuranceProspect,
  weeklyMinutesOfMonth,
} from "./social-insurance";

const h = 60;

describe("短時間の人の社会保険の適用の見込み（F-16）", () => {
  it("AC-F36 L-60: 1か月の時間を12分の52で割って、週の時間にする", () => {
    expect(weeklyMinutesOfMonth(87 * h)).toBe(Math.floor((87 * h * 12) / 52));
    expect(weeklyMinutesOfMonth(0)).toBe(0);
  });

  it("AC-F36 L-60: 連続する2か月で週20時間以上なら見込みあり。どちらかが届かなければなし", () => {
    // 週20時間は、1か月で 20 × 52 ÷ 12 = 86時間40分
    const reach = 86 * h + 40;
    expect(isSocialInsuranceProspect([reach, reach])).toBe(true);
    expect(isSocialInsuranceProspect([reach - 1, reach + 60])).toBe(false);
    expect(isSocialInsuranceProspect([reach])).toBe(false);
  });
});
