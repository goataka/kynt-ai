import { describe, expect, it } from "vitest";
import { Tab, bottomBarOrder, bottomBarTabs, tabGroups } from "./tabs";

describe("タブのまとまり", () => {
  it("AC-K41 どのタブも、どれか1つのまとまりにだけ入る", () => {
    const grouped = tabGroups.flatMap((group) => group.tabs);
    expect([...grouped].sort()).toEqual(Object.values(Tab).sort());
  });

  it("AC-K41 まとまりは4つまで、1つのまとまりの画面は5つまで", () => {
    expect(tabGroups.length).toBeLessThanOrEqual(4);
    for (const group of tabGroups) {
      expect(group.tabs.length).toBeLessThanOrEqual(5);
    }
  });
});

describe("スマートフォンの下の帯", () => {
  it("AC-K55 下の帯の順には、どのタブも1回だけ入る", () => {
    expect([...bottomBarOrder].sort()).toEqual(Object.values(Tab).sort());
  });

  it("AC-K55 だれでも、開ける画面のうち毎日使う4つを置く", () => {
    const employee = [
      Tab.punch,
      Tab.timesheet,
      Tab.request,
      Tab.leave,
      Tab.password,
    ];
    expect(bottomBarTabs(employee)).toEqual(employee.slice(0, 4));
    const manager = [...employee, Tab.approval, Tab.status, Tab.shifts];
    expect(bottomBarTabs(manager)).toEqual([
      Tab.punch,
      Tab.approval,
      Tab.timesheet,
      Tab.request,
    ]);
  });
});
