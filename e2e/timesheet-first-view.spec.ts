import { test } from "@playwright/test";
import {
  at,
  expectTimesheetFirstView,
  login,
  openWithTestData,
} from "./helpers";

test(
  "AC-K46 PC の幅で勤務表を開くと、動かさずに今月の合計と日の行が5行見え、確定のボタンは表の後ろにある",
  { tag: ["@UC-10", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    await expectTimesheetFirstView(page, 5);
  },
);
