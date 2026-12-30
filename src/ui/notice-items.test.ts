import { describe, expect, it } from "vitest";
import { bandItemsOf, type NoticeItem } from "./notice-items";
import { Tab } from "./tabs";

const item = (message: string, place: NoticeItem["place"]): NoticeItem => ({
  message,
  place,
  level: place === "everywhere" ? "violation" : "warning",
  correctionDate: undefined,
  tabs: [],
  timesheet: undefined,
});

const messagesOf = (items: readonly NoticeItem[], tab: Tab) =>
  bandItemsOf(items, tab, Tab.approval).map(({ message }) => message);

describe("AC-K107 画面ごとに帯で出す知らせ", () => {
  const legal = item("年5日", "legal");
  const daily = item("打刻漏れ", "daily");
  const backup = item("書き出し", "panelOnly");
  const items = [legal, item("36協定の予告", "legal"), daily, backup];

  it.each([
    // ログインした後に最初に出る画面
    [Tab.approval, ["年5日"]],
    [Tab.status, ["年5日"]],
    [Tab.punch, ["打刻漏れ"]],
    [Tab.timesheet, ["打刻漏れ"]],
    // ほかの画面は、上の帯の件数だけ
    [Tab.closing, []],
    [Tab.request, []],
    [Tab.shifts, []],
  ])("%s の画面には %j を出す", (tab, expected) => {
    expect(messagesOf(items, tab)).toEqual(expected);
  });

  it("AC-K45 L-04 L-12 上限超過と、データを失う恐れのある知らせは、どの画面でも、畳まずにすべて出す", () => {
    const over = [
      item("上限超過1", "everywhere"),
      item("上限超過2", "everywhere"),
    ];
    for (const tab of Object.values(Tab))
      expect(messagesOf([...over, ...items], tab)).toEqual([
        "上限超過1",
        "上限超過2",
      ]);
  });

  it("L-12 保存の容量の知らせはどの画面でも出し、その画面の1件も一緒に出す。上限超過がある時は、上限超過と容量だけ", () => {
    const storage = {
      ...item("容量", "everywhere"),
      level: "warning" as const,
    };
    expect(messagesOf([...items, storage], Tab.approval)).toEqual([
      "年5日",
      "容量",
    ]);
    expect(messagesOf([...items, storage], Tab.closing)).toEqual(["容量"]);
    expect(
      messagesOf(
        [item("上限超過", "everywhere"), ...items, storage],
        Tab.approval,
      ),
    ).toEqual(["上限超過", "容量"]);
  });

  it("書き出しの促しだけの時は、最初の画面にだけ出す", () => {
    expect(messagesOf([backup], Tab.approval)).toEqual(["書き出し"]);
    expect(messagesOf([backup], Tab.punch)).toEqual([]);
  });

  it("知らせが無ければ、何も出さない", () => {
    expect(messagesOf([], Tab.approval)).toEqual([]);
  });
});
