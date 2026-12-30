import { describe, expect, it } from "vitest";
import type { AttendanceRequest } from "../domain/request";
import { ownRequestsOf } from "./own-requests";

const request = (
  day: number,
  overrides: Partial<AttendanceRequest> = {},
): AttendanceRequest => ({
  id: `r${day}`,
  applicantId: "E004",
  kind: "overtime",
  targetDate: `2026-12-${String(day).padStart(2, "0")}`,
  reason: "",
  correctedPunch: undefined,
  status: "approved",
  requestedAt: `2026-12-${String(day).padStart(2, "0")}T09:00:00.000Z`,
  deciderId: undefined,
  decidedAt: undefined,
  decisionComment: "",
  ...overrides,
});
const ids = (requests: readonly AttendanceRequest[]) =>
  requests.map(({ id }) => id);

describe("自分の申請の並び（AC-D36）", () => {
  it("新しく出した順に並べ、10件までは分けない", () => {
    const requests = Array.from({ length: 10 }, (_, i) => request(i + 1));
    const { shown, older } = ownRequestsOf(requests);
    expect(ids(shown)).toEqual(ids(requests).reverse());
    expect(older).toEqual([]);
  });

  it("10件より前の申請は分ける。承認待ちは、いくつ前でも残す", () => {
    const requests = Array.from({ length: 13 }, (_, i) =>
      request(i + 1, i === 1 ? { status: "pending" } : {}),
    );
    const { shown, older } = ownRequestsOf(requests);
    expect(ids(shown).slice(-2)).toEqual(["r4", "r2"]);
    expect(ids(older)).toEqual(["r3", "r1"]);
  });

  it("同じ時に何件もできた申請は、対象の日の新しい順に並べる", () => {
    const requestedAt = "2026-12-01T00:00:00.000Z";
    const { shown } = ownRequestsOf([
      request(3, { requestedAt }),
      request(5, { requestedAt }),
      request(4, { requestedAt }),
    ]);
    expect(ids(shown)).toEqual(["r5", "r4", "r3"]);
  });
});
