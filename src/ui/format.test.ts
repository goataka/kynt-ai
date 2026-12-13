import { formatMinutes } from "./format";

describe("formatMinutes", () => {
  it.each([
    [0, "0:00"],
    [65, "1:05"],
    [480, "8:00"],
  ])("%d 分は %s", (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });
});
