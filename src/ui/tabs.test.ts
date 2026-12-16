import { describe, expect, it } from "vitest";
import { Tab, tabGroups } from "./tabs";

describe("タブのまとまり", () => {
  it("AC-K41 どのタブも、どれか1つのまとまりにだけ入る", () => {
    const grouped = tabGroups.flatMap((group) => group.tabs);
    expect([...grouped].sort()).toEqual(Object.values(Tab).sort());
  });
});
