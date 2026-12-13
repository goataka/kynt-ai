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
