import { testEmployees } from "../demo/test-data";
import { approverIdsFor } from "./approval";

describe("approverIdsFor", () => {
  it("AC-D01 AC-D02 直属の上長と、その代理承認者を返す", () => {
    expect(approverIdsFor("E009", testEmployees)).toEqual(["E008", "E003"]);
  });

  it("上長のいない人には承認者がいない", () => {
    expect(approverIdsFor("E001", testEmployees)).toEqual([]);
  });
});
