import { PunchKind, type Punch } from "./punch";
import { pcGapOf, pcGapText, type PcLog } from "./pc-log";

const at = (local: string) => new Date(`${local}:00+09:00`).toISOString();
const punch = (kind: Punch["kind"], local: string): Punch => ({
  id: `${kind}-${local}`,
  employeeId: "E004",
  kind,
  location: "office",
  punchedAt: at(local),
});
const log = (logon: string, logoff?: string): PcLog => ({
  id: "E004-2026-12-15",
  employeeId: "E004",
  date: "2026-12-15",
  logonAt: at(logon),
  logoffAt: logoff === undefined ? undefined : at(logoff),
});
const day = [
  punch(PunchKind.clockIn, "2026-12-15T09:00"),
  punch(PunchKind.clockOut, "2026-12-15T18:00"),
];

describe("L-32 A-08 パソコンの記録との照合", () => {
  it("L-32 AC-A10 ログオンより出勤が30分以上遅い日と、ログオフより退勤が30分以上早い日に差を出す", () => {
    const gap = pcGapOf(log("2026-12-15T08:20", "2026-12-15T18:45"), day);
    expect(gap).toEqual({
      lateClockInMinutes: 40,
      earlyClockOutMinutes: 45,
      noPunch: false,
    });
    expect(pcGapText(gap!)).toBe(
      "ログオンより出勤が40分遅い、ログオフより退勤が45分早い",
    );
  });

  it("L-32 AC-A10 差が29分までと、打刻の内側でパソコンを使った時は差を出さない", () => {
    expect(
      pcGapOf(log("2026-12-15T08:31", "2026-12-15T18:29"), day),
    ).toBeUndefined();
    expect(
      pcGapOf(log("2026-12-15T09:30", "2026-12-15T17:00"), day),
    ).toBeUndefined();
  });

  it("L-32 AC-A10 打刻の無い日にパソコンを使っていた時は差を出す", () => {
    const gap = pcGapOf(log("2026-12-15T10:00", "2026-12-15T11:00"), []);
    expect(gap?.noPunch).toBe(true);
    expect(pcGapText(gap!)).toBe("打刻が無い日にパソコンを使っています");
  });
});
