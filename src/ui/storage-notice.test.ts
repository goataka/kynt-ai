import type { Employee } from "../domain/employee";
import { storageWarningFor } from "./storage-notice";

const admin = {
  id: "E001",
  roles: ["admin", "employee"],
} as unknown as Employee;
const employee = { id: "E004", roles: ["employee"] } as unknown as Employee;

describe("保存の容量の予告", () => {
  it("AC-K19 8割を超えたら、システム管理者に割合と次にすることを出す", () => {
    expect(storageWarningFor(admin, 0.856)).toMatch(
      /^ブラウザの保存の容量の約85%を使っています。.*JSONを書き出して.*「容量が満ちた時」/,
    );
  });

  it("AC-K19 8割より下、分からない時、システム管理者でない人には出さない", () => {
    expect(storageWarningFor(admin, 0.79)).toBeUndefined();
    expect(storageWarningFor(admin, undefined)).toBeUndefined();
    expect(storageWarningFor(employee, 0.95)).toBeUndefined();
  });
});
