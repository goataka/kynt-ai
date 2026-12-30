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
const now = new Date("2026-12-31T00:00:00.000Z");
const ids = (requests: readonly AttendanceRequest[]) =>
  requests.map(({ id }) => id);

describe("自分の申請の並び（AC-D36）", () => {
  it("新しく出した順に並べ、10件までは分けない", () => {
    const requests = Array.from({ length: 10 }, (_, i) => request(i + 1));
    const { shown, older } = ownRequestsOf(requests, now);
    expect(ids(shown)).toEqual(ids(requests).reverse());
    expect(older).toEqual([]);
  });

  it("10件より前の申請は分ける。承認待ちは、いくつ前でも残す", () => {
    const requests = Array.from({ length: 13 }, (_, i) =>
      request(i + 1, i === 1 ? { status: "pending" } : {}),
    );
    const { shown, older } = ownRequestsOf(requests, now);
    expect(ids(shown).slice(-2)).toEqual(["r4", "r2"]);
    expect(ids(older)).toEqual(["r3", "r1"]);
  });

  it("差し戻された申請は、本人が出し直すので、差し戻されてから31日の間は残す", () => {
    const returned = (decidedAt: string) => ({
      status: "returned" as const,
      decidedAt,
    });
    // 後から出した申請が、まとめて承認された後でも残る
    const requests = Array.from({ length: 14 }, (_, i) =>
      request(
        i + 1,
        i === 0
          ? returned("2026-11-30T00:00:00.000Z")
          : i === 1
            ? returned("2026-11-29T23:59:59.000Z")
            : { decidedAt: "2026-12-30T00:00:00.000Z" },
      ),
    );
    const { shown, older } = ownRequestsOf(requests, now);
    expect(ids(shown).slice(-2)).toEqual(["r5", "r1"]);
    expect(ids(older)).toEqual(["r4", "r3", "r2"]);
  });

  it("同じ時に何件もできた申請は、対象の日の新しい順に並べる", () => {
    const requestedAt = "2026-12-01T00:00:00.000Z";
    const { shown } = ownRequestsOf(
      [
        request(3, { requestedAt }),
        request(5, { requestedAt }),
        request(4, { requestedAt }),
      ],
      now,
    );
    expect(ids(shown)).toEqual(["r5", "r4", "r3"]);
  });
});
