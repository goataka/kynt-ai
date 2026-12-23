import { effectivePunches } from "./effective-punches";
import type { Punch } from "./punch";
import type { AttendanceRequest } from "./request";

const clockIn: Punch = {
  id: "p1",
  employeeId: "e1",
  kind: "clockIn",
  location: "office",
  punchedAt: "2026-12-14T00:30:00Z",
};

const correction = (
  status: AttendanceRequest["status"],
  replacesPunchId?: string,
): AttendanceRequest => ({
  id: "r1",
  applicantId: "e1",
  kind: "punchCorrection",
  targetDate: "2026-12-14",
  reason: "押し忘れ",
  correctedPunch: {
    kind: "clockIn",
    location: "office",
    punchedAt: "2026-12-14T00:00:00Z",
    replacesPunchId,
  },
  status,
  requestedAt: "2026-12-14T01:00:00Z",
  deciderId: undefined,
  decidedAt: undefined,
  decisionComment: "",
});

describe("effectivePunches", () => {
  it("承認された修正だけを使い、置き換え先の打刻を外す", () => {
    const result = effectivePunches(
      "e1",
      [clockIn],
      [correction("approved", "p1")],
    );

    expect(result.map(({ id, punchedAt }) => [id, punchedAt])).toEqual([
      ["r1", "2026-12-14T00:00:00Z"],
    ]);
  });

  it("承認待ちの修正は使わない", () => {
    expect(
      effectivePunches("e1", [clockIn], [correction("pending", "p1")]),
    ).toEqual([clockIn]);
  });

  it("置き換え先の無い修正は、打刻を足す", () => {
    expect(
      effectivePunches("e1", [clockIn], [correction("approved")]),
    ).toHaveLength(2);
  });
});

describe("打刻修正で引き継ぐもの D-042", () => {
  const withKind = (
    kind: Punch["kind"],
    replacesPunchId: string,
  ): AttendanceRequest => {
    const base = correction("approved", replacesPunchId);
    return {
      ...base,
      correctedPunch: { ...base.correctedPunch!, kind },
    };
  };

  it("AC-A12 L-65 中抜けの開始の時刻を直しても、中抜けの印が残る。ほかの種類に直すと付かない", () => {
    const away: Punch = {
      ...clockIn,
      id: "p2",
      kind: "breakStart",
      location: "remote",
      away: true,
    };
    expect(
      effectivePunches("e1", [away], [withKind("breakStart", "p2")])[0],
    ).toMatchObject({ id: "r1", kind: "breakStart", away: true });
    expect(
      effectivePunches("e1", [away], [withKind("breakEnd", "p2")])[0]?.away,
    ).toBeUndefined();
  });

  it("AC-A08 訪問の開始の時刻を直しても、訪問先の名前が残る", () => {
    const visit: Punch = {
      ...clockIn,
      id: "p3",
      kind: "visitStart",
      place: "A社",
    };
    expect(
      effectivePunches("e1", [visit], [withKind("visitStart", "p3")])[0],
    ).toMatchObject({ id: "r1", place: "A社" });
  });
});
