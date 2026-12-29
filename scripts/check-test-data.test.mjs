import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  constValuesOf,
  dataPath,
  fieldsOf,
  missingOf,
} from "./check-test-data.mjs";

describe("試しのデータの確かめ", () => {
  it("D-083 試しのデータは、作るスクリプトの結果と同じ。手で直すと、次に作り直した時に消える", () => {
    const folder = mkdtempSync(join(tmpdir(), "test-data-"));
    try {
      const made = join(folder, "test-data.json");
      execFileSync("node", ["scripts/generate-test-data.mjs", made]);
      const read = (path) => JSON.parse(readFileSync(path, "utf8"));
      expect(read(dataPath)).toEqual(read(made));
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("型の項目と、const の表の値を読む", () => {
    const source = [
      "export type Employee = Readonly<{",
      "  id: string;",
      "  /** 説明 */",
      "  driver?: boolean | undefined;",
      "}>;",
      "export const Kind = {",
      '  fixed: "fixed",',
      '  flex: "flex",',
      "} as const;",
    ].join("\n");
    expect(fieldsOf(source, "Employee")).toEqual(["id", "driver"]);
    expect(constValuesOf(source, "Kind")).toEqual(["fixed", "flex"]);
  });

  it("試しのデータに無く、外す理由も無いものを返す", () => {
    const data = {
      collections: {
        employees: [{ id: "E1" }],
        workStyles: [{ kind: "fixed" }],
        requests: [{ kind: "leave" }],
      },
    };
    expect(
      missingOf(
        {
          employeeFields: ["id", "driver", "disasterRecoveryPeriods"],
          workStyleKinds: ["fixed", "flex"],
          requestKinds: ["leave", "remote"],
        },
        data,
      ),
    ).toEqual(["employee.driver", "workStyle.flex", "request.remote"]);
  });
});
