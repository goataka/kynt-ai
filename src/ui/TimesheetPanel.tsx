import { useState } from "react";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { groupByWorkDate, summarizeDay } from "../domain/work-time";
import { effectivePunchesOf } from "../usecases/attendance";
import { formatMinutes } from "./format";
import type { AppState } from "./useAppState";

type Props = Readonly<{ state: AppState; user: Employee }>;

const monthLength = "YYYY-MM".length;

export function TimesheetPanel({ state, user }: Props) {
  const thisMonth = toBusinessDate(state.dependencies.now()).slice(
    0,
    monthLength,
  );
  const [month, setMonth] = useState(thisMonth);
  const punches = effectivePunchesOf(state.dependencies, user.id);
  const days = [...groupByWorkDate(punches)]
    .filter(([date]) => date.startsWith(month))
    .map(([date, dayPunches]) => summarizeDay(date, dayPunches));
  const totalMinutes = days.reduce((sum, day) => sum + day.workMinutes, 0);
  const timeOrBlank = (instant: string | undefined) =>
    instant === undefined ? "" : toBusinessTime(instant);

  return (
    <section aria-labelledby="timesheet-heading">
      <h2 id="timesheet-heading">勤務表</h2>
      <label>
        月
        <input
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
      </label>
      <table>
        <thead>
          <tr>
            <th>日付</th>
            <th>出勤</th>
            <th>退勤</th>
            <th>休憩</th>
            <th>労働時間</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.date}>
              <td>{day.date}</td>
              <td>{timeOrBlank(day.firstClockIn)}</td>
              <td>{timeOrBlank(day.lastClockOut)}</td>
              <td>{formatMinutes(day.breakMinutes)}</td>
              <td>{formatMinutes(day.workMinutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>月の労働時間：{formatMinutes(totalMinutes)}</p>
    </section>
  );
}
