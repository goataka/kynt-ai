import { demoEmployees } from "../demo/demo-data";
import { approverIdsFor } from "./approval";

describe("approverIdsFor", () => {
  it("直属の上長と、その代理承認者を返す", () => {
    expect(approverIdsFor("demo-employee", demoEmployees)).toEqual([
      "demo-manager",
      "demo-hr",
    ]);
  });

  it("上長のいない人には承認者がいない", () => {
    expect(approverIdsFor("demo-manager", demoEmployees)).toEqual([]);
  });
});
