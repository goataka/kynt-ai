import {
  timeOnWorkDate,
  fromBusinessDateTime,
  isInstantText,
  isMonthText,
  toBusinessDate,
  toBusinessTime,
} from "./business-date";

describe("日本の日付と時刻", () => {
  it("UTC の15時は、日本では次の日の0時", () => {
    expect(toBusinessDate("2026-12-13T15:00:00Z")).toBe("2026-12-14");
    expect(toBusinessTime("2026-12-13T15:00:00Z")).toBe("00:00");
  });

  it("画面で入力した日本の日時を ISO 8601 にする", () => {
    expect(fromBusinessDateTime("2026-12-14T09:00")).toBe(
      "2026-12-14T00:00:00.000Z",
    );
  });
});

describe("勤務の日の行の時刻 AC-C41", () => {
  it("勤務の日の次の日の打刻には「翌」を付ける", () => {
    expect(timeOnWorkDate("2026-12-12T15:30:00.000Z", "2026-12-12")).toBe(
      "翌00:30",
    );
    expect(timeOnWorkDate("2026-12-12T13:00:00.000Z", "2026-12-12")).toBe(
      "22:00",
    );
  });
});

describe("月と時刻の書き方 D-052", () => {
  it.each([
    ["2026-12", true],
    ["202612-12", false],
    ["2026-13", false],
    ["2026-00", false],
    ["", false],
  ])("AC-D30 %s は月として %s", (value, expected) => {
    expect(isMonthText(value)).toBe(expected);
  });

  it.each([
    ["2026-12-14T09:00:00Z", true],
    ["+202612-12-14T09:00:00Z", false],
    ["2026-12-14T25:00:00Z", false],
    ["2026-12-14T09:00", true],
    ["2026-12-14T09:00:00.000+09:00", true],
    ["2026-02-30T09:00:00Z", false],
    ["Dec 1 2026", false],
    ["-002026-12-14T09:00:00Z", false],
  ])("AC-D30 %s は時刻として %s", (value, expected) => {
    expect(isInstantText(value)).toBe(expected);
  });
});
