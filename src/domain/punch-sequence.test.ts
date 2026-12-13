import type { Punch, PunchKind } from "./punch";
import { allowedNextKinds } from "./punch-sequence";

const today = "2026-12-14";

const punchOf = (kind: PunchKind): Punch => ({
  id: kind,
  employeeId: "e1",
  kind,
  location: "office",
  punchedAt: "2026-12-14T00:00:00Z",
});

describe("allowedNextKinds", () => {
  it.each([
    [[], ["clockIn"]],
    [["clockIn"], ["breakStart", "clockOut"]],
    [["clockIn", "breakStart"], ["breakEnd"]],
    [
      ["clockIn", "breakStart", "breakEnd"],
      ["breakStart", "clockOut"],
    ],
    [["clockIn", "clockOut"], ["clockIn"]],
  ] as const)("%j の後は %j を押せる", (history, expected) => {
    expect(allowedNextKinds(history.map(punchOf), today)).toEqual(expected);
  });

  it("前の日に退勤を忘れた時は、出勤も退勤も押せる", () => {
    const yesterday = {
      ...punchOf("clockIn"),
      punchedAt: "2026-12-13T00:00:00Z",
    };

    expect(allowedNextKinds([yesterday], today)).toEqual([
      "clockIn",
      "breakStart",
      "clockOut",
    ]);
  });
});
