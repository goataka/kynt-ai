import {
  fromBusinessDateTime,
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
