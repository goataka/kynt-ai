import type { Punch, PunchKind } from "./punch";
import { allowedNextKinds } from "./punch-sequence";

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
    expect(allowedNextKinds(history.map(punchOf))).toEqual(expected);
  });
});
