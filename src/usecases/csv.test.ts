import { toAuditCsv } from "./audit-view";
import { parseCsv, toCsv } from "./csv";
import { toPayrollCsv } from "./payroll";

const bodyOf = (csv: string) => csv.replace("﻿", "").split("\r\n");

describe("toCsv の数式の注入を防ぐ", () => {
  it("数式として読まれる文字で始まる文字の値は、先頭にアポストロフィを付ける", () => {
    const csv = toCsv([["=1+1", "+cmd", "@SUM(A1)", "-x", "＝1", "\tA"]]);
    expect(csv).toBe(`﻿'=1+1,'+cmd,'@SUM(A1),'-x,'＝1,'\tA\r\n`);
  });

  it("先頭がCRの文字列の値は、前に ' を付けて引用符で囲む", () => {
    expect(toCsv([["\r=1"]])).toBe('﻿"\'\r=1"\r\n');
  });

  it("数と負の時間はそのまま出す", () => {
    expect(
      toCsv([[480, -30, 0, 1.5, -3, "-1:30", "-0.5", "8:00", "E001"]]),
    ).toBe("﻿480,-30,0,1.5,-3,-1:30,-0.5,8:00,E001\r\n");
  });

  it("途中に式の文字がある値と、日付の値は変えない", () => {
    expect(bodyOf(toCsv([["a=1", "2026-12-14", "E-001", ""]]))[0]).toBe(
      "a=1,2026-12-14,E-001,",
    );
  });

  it("引用符で囲む値にも付ける", () => {
    expect(toCsv([['=HYPERLINK("x","y")']])).toBe(
      `﻿"'=HYPERLINK(""x"",""y"")"\r\n`,
    );
  });

  it("書き出した値を読み込むと元に戻る", () => {
    const rows = [
      ["=1+1", "@a", "名前", "-1:30", "'普通の引用", '=HYPERLINK("x","y")'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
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
        workingMinutes: 9600,
        department: "=営業",
        workStyleName: "固定",
        workStyleKind: "固定時間",
        lateCount: 0,
        lateMinutes: 0,
        earlyCount: 0,
        earlyMinutes: 0,
        absentDays: 0,
        noRecordDays: 0,
        onCallDays: 0,
        annualLeaveHours: 0,
      },
    ]);

    expect(bodyOf(csv)[1]).toBe(
      "X1,'=試し,2026-12,20,9600,120,60,0,30,0,0,1.5,9600,'=営業,固定,固定時間,0,0,0,0,0,0,0,0",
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
          detail: "-cmd",
        },
      ],
      [],
    );

    // 書き出したままの値を見る。読み込むとアポストロフィは外れる
    const cells = (bodyOf(csv)[1] ?? "").split(",");
    expect(cells.length).toBeGreaterThan(1);
    expect(cells.every((cell) => !/^[=+\-@\t\r＝＋－＠]/.test(cell))).toBe(
      true,
    );
  });
});
