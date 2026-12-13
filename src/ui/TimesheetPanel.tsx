import { useState } from "react";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { dayTypeLabels } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import {
  annualLeaveTypeId,
  leaveDaysOf,
  leaveUnitLabels,
} from "../domain/leave";
import { PunchKind } from "../domain/punch";
import type { DailyResult } from "../domain/time-calculation";
import { workStyleKindLabels } from "../domain/work-style";
import { monthlyTimesheetOf } from "../usecases/timesheet";
import { formatMinutes } from "./format";
import type { AppState } from "./useAppState";

type Props = Readonly<{ state: AppState; user: Employee }>;

const monthLength = "YYYY-MM".length;

function flagsOf(day: DailyResult) {
  return [
    day.missingClockOut ? "打刻漏れ" : undefined,
    day.insufficientBreak ? "休憩不足" : undefined,
  ].filter((flag) => flag !== undefined);
}

/** 0分は空にして、働いた日の数字を見つけやすくする */
const minutesOrBlank = (minutes: number) =>
  minutes === 0 ? "" : formatMinutes(minutes);

export function TimesheetPanel({ state, user }: Props) {
  const thisMonth = toBusinessDate(state.dependencies.now()).slice(
    0,
    monthLength,
  );
  const [month, setMonth] = useState(thisMonth);
  const { style, result, punchesByDate, leaves } = monthlyTimesheetOf(
    state.dependencies,
    user,
    month,
  );
  const timeOf = (date: string, kind: PunchKind, pick: "first" | "last") => {
    const matched = (punchesByDate.get(date) ?? []).filter(
      (punch) => punch.kind === kind,
    );
    const punch = pick === "first" ? matched[0] : matched.at(-1);
    return punch === undefined ? "" : toBusinessTime(punch.punchedAt);
  };

  const { leaveTypes } = state.dependencies.repositories.settings.get();
  const leaveLabelsOf = (date: string) =>
    leaves
      .filter((leave) => leave.date === date)
      .map(
        (leave) =>
          `${leaveTypes.find(({ id }) => id === leave.typeId)?.name ?? leave.typeId}（${leaveUnitLabels[leave.unit]}）`,
      );
  const annualLeaveDays = leaves
    .filter((leave) => leave.typeId === annualLeaveTypeId)
    .reduce((sum, leave) => sum + leaveDaysOf(leave.unit), 0);

  return (
    <section aria-labelledby="timesheet-heading">
      <h2 id="timesheet-heading">勤務表</h2>
      <p>
        勤務形態：{style.name}（{workStyleKindLabels[style.kind]}）
      </p>
      <label>
        月
        <input
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
      </label>
      <div className="table-scroll">
        <table>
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
              <th>状態</th>
            </tr>
          </thead>
          <tbody>
            {result.days.map((day) => (
              <tr key={day.date}>
                <td>{day.date}</td>
                <td>{dayTypeLabels[day.dayType]}</td>
                <td>{timeOf(day.date, PunchKind.clockIn, "first")}</td>
                <td>{timeOf(day.date, PunchKind.clockOut, "last")}</td>
                <td>{minutesOrBlank(day.breakMinutes)}</td>
                <td>{minutesOrBlank(day.actualMinutes)}</td>
                <td>{minutesOrBlank(day.scheduledExcessMinutes)}</td>
                <td>{minutesOrBlank(day.legalOvertimeMinutes)}</td>
                <td>{minutesOrBlank(day.nightMinutes)}</td>
                <td>{minutesOrBlank(day.legalHolidayMinutes)}</td>
                <td>{minutesOrBlank(day.scheduledHolidayMinutes)}</td>
                <td>
                  {[...leaveLabelsOf(day.date), ...flagsOf(day)].join("、")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="totals">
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
