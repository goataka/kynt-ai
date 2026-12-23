import { describe, expect, it } from "vitest";
import { calculationBasisOf } from "./calculation-basis";
import { SecondJobOrder } from "./employee";
import { WorkStyleKind, type WorkStyle } from "./work-style";

const styleOf = (kind: WorkStyleKind, deemedMinutes = 0): WorkStyle => ({
  id: "W99",
  name: "試しの勤務形態",
  kind,
  scheduledMinutes: 480,
  deemedMinutes,
});

const basisOf = (kind: WorkStyleKind, deemedMinutes = 0) =>
  calculationBasisOf({
    style: styleOf(kind, deemedMinutes),
    legalHolidayWeekday: 0,
    frameMinutes: 177 * 60 + 8,
  });

const find = (kind: WorkStyleKind, item: string, deemedMinutes = 0) => {
  const found = basisOf(kind, deemedMinutes).find((b) => b.item === item);
  if (!found) throw new Error(`${item} がありません`);
  return found;
};

describe("勤務表の時間の数え方と根拠", () => {
  it("AC-C34 勤務表の時間の列と合計のすべてに、数え方と根拠を出す", () => {
    for (const kind of Object.values(WorkStyleKind)) {
      const basis = basisOf(kind);
      expect(basis.map((b) => b.item)).toEqual([
        "実労働",
        "休憩",
        "所定外",
        "法定外",
        "うち60時間超",
        "深夜",
        "法定休日",
        "所定休日",
      ]);
      for (const { rule, law } of basis) {
        expect(rule).not.toBe("");
        expect(law).not.toBe("");
      }
    }
  });

  it("AC-C35 固定時間の法定外は、1日8時間と週40時間で、第32条を示す", () => {
    const basis = find(WorkStyleKind.fixed, "法定外");
    expect(basis.rule).toContain("1日8時間と週40時間");
    expect(basis.law).toContain("第32条");
    expect(basis.matrixIds).toEqual(["L-01"]);
  });

  it("AC-C35 フレックスの法定外は、期間の総枠で数え、総枠の時間と第32条の3を示す", () => {
    const basis = find(WorkStyleKind.flex, "法定外");
    expect(basis.rule).toContain("総枠の177時間8分");
    expect(basis.rule).toContain("1日や1週では数えません");
    expect(basis.law).toContain("第32条の3");
  });

  it("AC-C35 1か月単位の変形の法定外は、日、週、期間の3つの基準で数える", () => {
    const basis = find(WorkStyleKind.variableMonthly, "法定外");
    expect(basis.rule).toContain("その日の所定の長い方");
    expect(basis.rule).toContain("総枠の177時間8分");
    expect(basis.law).toContain("第32条の2");
  });

  it("AC-C35 AC-B34 1年単位の変形の法定外は、週を月をまたいで数え、対象期間の総枠を最後の月に足す", () => {
    const basis = calculationBasisOf({
      style: {
        ...styleOf(WorkStyleKind.variableYearly),
        variablePeriodMonths: 12,
      },
      legalHolidayWeekday: 0,
      frameMinutes: 177 * 60 + 8,
    }).find((b) => b.item === "法定外")!;
    expect(basis.rule).toContain("対象期間（12か月）");
    expect(basis.rule).toContain("月をまたいで");
    expect(basis.law).toContain("第32条の4");
    expect(find(WorkStyleKind.variableYearly, "所定休日").rule).toContain(
      "勤務パターンの割り当ての無い日",
    );
  });

  it("AC-B30 清算期間3か月のフレックスの法定外は、週平均50時間と期間の総枠で数える", () => {
    const basis = calculationBasisOf({
      style: {
        ...styleOf(WorkStyleKind.flex),
        flexSettlementMonths: 3,
        flexSettlementStartMonth: "2027-01",
      },
      legalHolidayWeekday: 0,
      frameMinutes: 0,
    }).find((b) => b.item === "法定外");
    expect(basis?.rule).toContain("清算期間は3か月");
    expect(basis?.rule).toContain("週平均50時間");
    expect(basis?.law).toContain("第32条の3第2項");
  });

  it("AC-C35 裁量労働の法定外は、みなし時間で数える", () => {
    const basis = find(WorkStyleKind.discretionary, "法定外", 540);
    expect(basis.rule).toContain("みなし時間の9時間");
    expect(basis.law).toContain("第38条の3");
  });

  it("AC-C35 管理監督者は、法定外と休日を数えないが、深夜は数える", () => {
    for (const item of ["法定外", "うち60時間超", "法定休日", "所定休日"]) {
      expect(find(WorkStyleKind.manager, item).law).toBe("労働基準法第41条");
    }
    expect(find(WorkStyleKind.manager, "深夜").rule).toContain(
      "管理監督者も数えます",
    );
    expect(find(WorkStyleKind.manager, "休憩").rule).toContain(
      "印を出しません",
    );
  });

  it("AC-C36 法定休日は、その人の法定休日の曜日を示す", () => {
    const basis = calculationBasisOf({
      style: styleOf(WorkStyleKind.fixed),
      legalHolidayWeekday: 6,
      frameMinutes: 0,
    }).find((b) => b.item === "法定休日");
    expect(basis?.rule).toContain("毎週土曜日");
  });

  it("AC-C36 実労働は丸めないことを、通達とともに示す", () => {
    const basis = find(WorkStyleKind.shift, "実労働");
    expect(basis.rule).toContain("丸めはしません");
    expect(basis.law).toContain("基発150号");
  });

  it("AC-C36 副業・兼業の人は、管理モデルの先か後かで法定外の数え方を示す", () => {
    const basisOf = (order: SecondJobOrder) =>
      calculationBasisOf({
        style: styleOf(WorkStyleKind.fixed),
        legalHolidayWeekday: 0,
        frameMinutes: 0,
        secondJob: {
          order,
          ownLimitHours: 30,
          otherLimitHours: 50,
          from: "2026-12-01",
        },
      }).find((b) => b.item === "副業・兼業との通算");
    expect(basisOf(SecondJobOrder.first)?.rule).toContain(
      "自社の法定外だけを法定外",
    );
    expect(basisOf(SecondJobOrder.later)?.rule).toContain(
      "自社で働いた時間をすべて法定外",
    );
    expect(basisOf(SecondJobOrder.later)?.law).toContain("第38条第1項");
    expect(
      calculationBasisOf({
        style: styleOf(WorkStyleKind.fixed),
        legalHolidayWeekday: 0,
        frameMinutes: 0,
      }).some((b) => b.item === "副業・兼業との通算"),
    ).toBe(false);
  });

  it("AC-C36 法定休日と所定休日は、振替の後の区分で数えることを示す", () => {
    for (const item of ["法定休日", "所定休日"]) {
      expect(find(WorkStyleKind.fixed, item).rule).toContain(
        "振替が承認された日は、振り替えた後の区分",
      );
    }
  });

  it("AC-C36 所定休日は、1か月単位の変形では割り当ての無い日、ほかはその人の休日の曜日で示す", () => {
    expect(find(WorkStyleKind.variableMonthly, "所定休日").rule).toContain(
      "勤務パターンの割り当ての無い日",
    );
    expect(find(WorkStyleKind.fixed, "所定休日").rule).toContain(
      "その人の休日の曜日",
    );
  });

  it("所定外は、所定を使う勤務形態だけで数える", () => {
    expect(find(WorkStyleKind.fixed, "所定外").rule).toContain("所定を超え");
    expect(find(WorkStyleKind.flex, "所定外").rule).toContain(
      "所定外は数えません",
    );
  });
});
