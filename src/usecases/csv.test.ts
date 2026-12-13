import { toAuditCsv } from "./audit-view";
import { parseCsv, toCsv } from "./csv";
import { toPayrollCsv } from "./payroll";

const bodyOf = (csv: string) => csv.replace("﻿", "").split("\r\n");

describe("CSVの式の注入を防ぐ", () => {
  it.each([
    ["=", "=1+1", "'=1+1"],
    ["+", "+81", "'+81"],
    ["-", "-1", "'-1"],
    ["@", "@SUM(A1)", "'@SUM(A1)"],
    ["タブ", "\t=1", "'\t=1"],
  ])("先頭が%sの文字列の値は、前に ' を付ける", (_, value, expected) => {
    expect(bodyOf(toCsv([[value]]))[0]).toBe(expected);
  });

  it("先頭がCRの文字列の値は、前に ' を付けて引用符で囲む", () => {
    expect(toCsv([["\r=1"]])).toBe('﻿"\'\r=1"\r\n');
  });

  it("引用符やカンマを含む式は、' を付けてから引用符で囲む", () => {
    const csv = toCsv([['=HYPERLINK("x","y")']]);

    expect(bodyOf(csv)[0]).toBe('"\'=HYPERLINK(""x"",""y"")"');
    expect(parseCsv(csv)).toEqual([['\'=HYPERLINK("x","y")']]);
  });

  it("数の値は変えない。負の数も数のまま出す", () => {
    expect(bodyOf(toCsv([[480, -30, 0, 1.5]]))[0]).toBe("480,-30,0,1.5");
  });

  it("途中に式の文字がある値と、日付の値は変えない", () => {
    expect(bodyOf(toCsv([["a=1", "2026-12-14", "E-001", ""]]))[0]).toBe(
      "a=1,2026-12-14,E-001,",
    );
  });

  it("AC-G04 L-20 給与向けのCSVの数の列は変わらず、文字の列だけを無害にする", () => {
    const csv = toPayrollCsv([
      {
        employeeId: "X1",
        name: "=試し",
        month: "2026-12",
        workDays: 20,
        actualMinutes: 9600,
        scheduledExcessMinutes: 120,
        legalOvertimeMinutes: 60,
        overSixtyHoursMinutes: 0,
        nightMinutes: 30,
        legalHolidayMinutes: 0,
        scheduledHolidayMinutes: 0,
        annualLeaveDays: 1.5,
      },
    ]);

    expect(bodyOf(csv)[1]).toBe(
      "X1,'=試し,2026-12,20,9600,120,60,0,30,0,0,1.5",
    );
  });

  it("AC-I02 監査ログのCSVで、入れられた番号が式として動かない", () => {
    const csv = toAuditCsv(
      [
        {
          id: "l1",
          actorId: "=cmd",
          action: "loginFailed",
          targetId: "@x",
          occurredAt: "2026-12-14T00:00:00.000Z",
          detail: "-1",
        },
      ],
      [],
    );

    const [cells] = parseCsv(bodyOf(csv)[1] ?? "");
    expect(cells).toBeDefined();
    expect(cells?.every((cell) => !/^[=+\-@\t\r]/.test(cell))).toBe(true);
  });
});
