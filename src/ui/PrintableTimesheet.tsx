import { dayTypeLabels } from "../domain/calendar";
import { employeeOn, type Employee } from "../domain/employee";
import type { Period } from "../domain/closing";
import type { MonthlyResult } from "../domain/time-calculation";
import type { WorkStyle } from "../domain/work-style";
import { formatMinutes } from "./format";

type Props = Readonly<{
  target: Employee;
  month: string;
  period: Period;
  style: WorkStyle;
  result: MonthlyResult;
  stageLabel: string;
  printedOn: string;
  timeOf: (date: string, kind: "clockIn" | "clockOut") => string;
  noteOf: (date: string) => string;
  annualLeaveDays: number;
}>;

const minutesOrBlank = (minutes: number) =>
  minutes === 0 ? "" : formatMinutes(minutes);

/**
 * 印刷用の個人別の月の勤務表。ボタンと入力欄は入れない。要件 G-07、受け入れ基準 AC-G06
 * 労働基準法第109条の記録を、調査や本人の確かめの時に紙で出すため
 */
export function PrintableTimesheet({
  target,
  month,
  period,
  style,
  result,
  stageLabel,
  printedOn,
  timeOf,
  noteOf,
  annualLeaveDays,
}: Props) {
  return (
    <section className="printable" aria-label="印刷用の勤務表">
      <h3>{`${month}の勤務表`}</h3>
      <dl className="totals">
        <dt>従業員番号</dt>
        <dd>{target.id}</dd>
        <dt>氏名</dt>
        <dd>{target.name}</dd>
        <dt>所属</dt>
        {/* 所属は、その月の分の最後の日の所属。給与向けの集計とそろえる（要件 H-06） */}
        <dd>{employeeOn(target, period.last).department}</dd>
        <dt>勤務形態</dt>
        <dd>{style.name}</dd>
        <dt>集計期間</dt>
        <dd>{`${period.first}から${period.last}`}</dd>
        <dt>締めの状態</dt>
        <dd>{stageLabel}</dd>
        <dt>印刷した日</dt>
        <dd>{printedOn}</dd>
      </dl>
      {/* TableScroll の外：印刷する表で、紙の幅に収めるため折り返す */}
      <table>
        <caption>{`${target.name}さんの${month}の日ごとの時間`}</caption>
        <thead>
          <tr>
            <th>日付</th>
            <th>区分</th>
            <th>出勤</th>
            <th>退勤</th>
            <th>休憩</th>
            <th>実労働</th>
            <th>所定外</th>
            <th>法定外</th>
            <th>深夜</th>
            <th>法定休日</th>
            <th>所定休日</th>
            <th>備考</th>
          </tr>
        </thead>
        <tbody>
          {result.days.map((day) => (
            <tr key={day.date}>
              <td>{day.date}</td>
              <td>{dayTypeLabels[day.dayType]}</td>
              <td>{timeOf(day.date, "clockIn")}</td>
              <td>{timeOf(day.date, "clockOut")}</td>
              <td>{minutesOrBlank(day.breakMinutes)}</td>
              <td>{minutesOrBlank(day.actualMinutes)}</td>
              <td>{minutesOrBlank(day.scheduledExcessMinutes)}</td>
              <td>{minutesOrBlank(day.legalOvertimeMinutes)}</td>
              <td>{minutesOrBlank(day.nightMinutes)}</td>
              <td>{minutesOrBlank(day.legalHolidayMinutes)}</td>
              <td>{minutesOrBlank(day.scheduledHolidayMinutes)}</td>
              <td>{noteOf(day.date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="totals" aria-label="月の合計">
        <dt>出勤日数</dt>
        <dd>{result.workDays}日</dd>
        <dt>実労働</dt>
        <dd>{formatMinutes(result.actualMinutes)}</dd>
        <dt>労働時間</dt>
        <dd>{formatMinutes(result.workingMinutes)}</dd>
        <dt>所定外</dt>
        <dd>{formatMinutes(result.scheduledExcessMinutes)}</dd>
        <dt>法定外</dt>
        <dd>{formatMinutes(result.legalOvertimeMinutes)}</dd>
        <dt>うち60時間超</dt>
        <dd>{formatMinutes(result.overSixtyHoursMinutes)}</dd>
        <dt>深夜</dt>
        <dd>{formatMinutes(result.nightMinutes)}</dd>
        <dt>法定休日</dt>
        <dd>{formatMinutes(result.legalHolidayMinutes)}</dd>
        <dt>所定休日</dt>
        <dd>{formatMinutes(result.scheduledHolidayMinutes)}</dd>
        <dt>有休取得日数</dt>
        <dd>{annualLeaveDays}日</dd>
      </dl>
    </section>
  );
}
