import { describe, expect, it } from "vitest";
import {
  childCareLeaveTypeId,
  familyCareLeaveTypeId,
  familyLeaveDaysFor,
  familyLeaveStatusOf,
  familyLeaveYearOf,
  withFamilyLeaveTypes,
} from "./family-leave";

describe("子の看護等休暇と介護休暇", () => {
  it("AC-E33 対象が1人なら年5日、2人以上なら年10日、0人なら0日", () => {
    expect(familyLeaveDaysFor(0)).toBe(0);
    expect(familyLeaveDaysFor(1)).toBe(5);
    expect(familyLeaveDaysFor(2)).toBe(10);
    expect(familyLeaveDaysFor(3)).toBe(10);
  });

  it("AC-E34 年度は4月1日から翌年3月31日で、年度ごとに数え直す", () => {
    expect(familyLeaveYearOf("2027-03-31")).toEqual({
      first: "2026-04-01",
      last: "2027-03-31",
    });
    expect(familyLeaveYearOf("2027-04-01").first).toBe("2027-04-01");
    const taken = [
      {
        date: "2027-03-30",
        typeId: childCareLeaveTypeId,
        unit: "full" as const,
      },
      {
        date: "2027-04-02",
        typeId: childCareLeaveTypeId,
        unit: "morning" as const,
      },
      {
        date: "2027-04-03",
        typeId: familyCareLeaveTypeId,
        unit: "full" as const,
      },
    ];
    expect(
      familyLeaveStatusOf(childCareLeaveTypeId, 1, taken, "2027-04-10"),
    ).toMatchObject({ days: 5, used: 0.5, remaining: 4.5 });
    expect(
      familyLeaveStatusOf(childCareLeaveTypeId, 1, taken, "2027-03-01"),
    ).toMatchObject({ used: 1, remaining: 4 });
  });

  it("会社の休暇の種類に無い時だけ足し、会社が付けた名前と有給は残す", () => {
    const types = withFamilyLeaveTypes([
      { id: childCareLeaveTypeId, name: "看護休暇", paid: true },
    ]);
    expect(types).toEqual([
      { id: childCareLeaveTypeId, name: "看護休暇", paid: true },
      { id: familyCareLeaveTypeId, name: "介護休暇", paid: false },
    ]);
  });
});
