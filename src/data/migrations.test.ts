import { migrate, schemaVersion, UnsupportedVersionError } from "./migrations";

describe("保存の形の移行", () => {
  it("AC-K05 版1から今の版まで順に移行する", () => {
    const migrated = migrate({ employees: [{ id: "e1" }] }, 1);

    expect(migrated.employees).toEqual([{ id: "e1" }]);
    expect(migrated.monthlyRecords).toEqual([]);
    expect(migrated.monthlyCloses).toEqual([]);
    expect(migrated.shiftAssignments).toEqual([]);
    expect(migrated.healthInterviewRequests).toEqual([]);
  });

  it("AC-K05 版3のデータに医師の面接指導の申出が無い時は空で足し、ほかは変えない", () => {
    const migrated = migrate({ shiftAssignments: [{ id: "s1" }] }, 3);

    expect(migrated.shiftAssignments).toEqual([{ id: "s1" }]);
    expect(migrated.healthInterviewRequests).toEqual([]);
    expect(
      migrate({ healthInterviewRequests: [{ id: "h1" }] }, 3)
        .healthInterviewRequests,
    ).toEqual([{ id: "h1" }]);
  });

  it("AC-K05 版2から移すと、シフトの割り当てを空で足し、ほかは変えない", () => {
    const migrated = migrate(
      { employees: [{ id: "e1" }], monthlyCloses: [{ id: "c1" }] },
      2,
    );

    expect(migrated.monthlyCloses).toEqual([{ id: "c1" }]);
    expect(migrated.shiftAssignments).toEqual([]);
  });

  it("今の版はそのまま", () => {
    const collections = {
      employees: [{ id: "e1" }],
      healthInterviewRequests: [],
      pcLogs: [],
      healthMeasures: [],
      onCallDuties: [],
      absenceDecisions: [],
    };

    expect(migrate(collections, schemaVersion)).toBe(collections);
  });

  it.each([0, schemaVersion + 1, 1.5])("版 %s は読めない", (version) => {
    expect(() => migrate({}, version)).toThrow(UnsupportedVersionError);
  });
});
