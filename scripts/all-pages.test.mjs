import { describe, expect, it } from "vitest";
import { latestRun } from "kynt-ai-team/scripts/check-head-checks.mjs";
import { allPages } from "./all-pages.mjs";

/** 100件ずつに分けて答える、GitHub の代わり */
const server = (items, key) => {
  const asked = [];
  const get = (path) => {
    asked.push(path);
    const page = Number(
      new URL(path, "https://example.com").searchParams.get("page"),
    );
    const part = items.slice((page - 1) * 100, page * 100);
    return key ? { total_count: items.length, [key]: part } : part;
  };
  return { get, asked };
};

describe("allPages", () => {
  it("100件より後にある確かめも読む（D-095）", () => {
    const skipped = Array.from({ length: 122 }, () => ({
      name: "send",
      conclusion: "skipped",
    }));
    const { get, asked } = server(
      [...skipped, { name: "check", conclusion: "success" }],
      "check_runs",
    );
    const runs = allPages(
      get,
      "repos/o/r/commits/abc/check-runs",
      "check_runs",
    );
    expect(runs).toHaveLength(123);
    expect(latestRun(runs, "check")?.conclusion).toBe("success");
    expect(asked).toEqual([
      "repos/o/r/commits/abc/check-runs?per_page=100&page=1",
      "repos/o/r/commits/abc/check-runs?per_page=100&page=2",
    ]);
  });

  it("ちょうど100件の時は、次のページが空なのを見て終わる", () => {
    const { get, asked } = server(Array.from({ length: 100 }, (_, i) => i));
    expect(allPages(get, "repos/o/r/pulls/1/reviews")).toHaveLength(100);
    expect(asked).toHaveLength(2);
  });

  it("1件も無い時は、空の一覧を返す", () => {
    const { get } = server([], "check_runs");
    expect(allPages(get, "x", "check_runs")).toEqual([]);
  });
});
