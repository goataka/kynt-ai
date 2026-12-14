import { useState } from "react";
import type { CompanyCalendar, Weekday } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { annualLeaveTypeId, type LeaveType } from "../domain/leave";
import { restIntervalOf } from "../domain/rest-interval";
import {
  saveCalendar,
  saveLeaveTypes,
  saveRestInterval,
} from "../usecases/settings";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 休日と休暇の種類を見られる人。要件 H-03、E-05、画面 S-15 */
export const canSeeCompany = (user: Employee) =>
  user.roles.includes("hr") || user.roles.includes("admin");

const weekdays: readonly { day: Weekday; label: string }[] = [
  { day: 0, label: "日曜" },
  { day: 1, label: "月曜" },
  { day: 2, label: "火曜" },
  { day: 3, label: "水曜" },
  { day: 4, label: "木曜" },
  { day: 5, label: "金曜" },
  { day: 6, label: "土曜" },
];

export function CompanyPanel({ state, user, onError }: Props) {
  return (
    <section aria-labelledby="company-heading">
      <h2 id="company-heading">休日と休暇の種類</h2>
      <CalendarForm state={state} user={user} onError={onError} />
      <LeaveTypesForm state={state} user={user} onError={onError} />
      <RestIntervalForm state={state} user={user} onError={onError} />
    </section>
  );
}

function CalendarForm({ state, user, onError }: Props) {
  const { calendar } = state.dependencies.repositories.settings.get();
  const [newHoliday, setNewHoliday] = useState("");
  const [year, setYear] = useState(
    state.dependencies.now().getFullYear().toString(),
  );
  const { record, fieldProps } = useFieldErrors();
  const save = (next: CompanyCalendar) => {
    const message = state.run(
      () => saveCalendar(state.dependencies, user, next),
      record(),
    );
    onError(message);
    return message === undefined;
  };
  const shown = calendar.holidays.filter((date) => date.startsWith(year));
  const years = [
    ...new Set([year, ...calendar.holidays.map((date) => date.slice(0, 4))]),
  ].sort();

  return (
    <>
      <h3>休日の決まり</h3>
      <label>
        法定休日の曜日
        <select
          value={calendar.legalHolidayWeekday}
          onChange={(event) =>
            save({
              ...calendar,
              legalHolidayWeekday: Number(event.target.value) as Weekday,
            })
          }
        >
          {weekdays.map(({ day, label }) => (
            <option key={day} value={day}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>所定休日の曜日</legend>
        {weekdays
          .filter(({ day }) => day !== calendar.legalHolidayWeekday)
          .map(({ day, label }) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={calendar.scheduledHolidayWeekdays.includes(day)}
                onChange={(event) =>
                  save({
                    ...calendar,
                    scheduledHolidayWeekdays: event.target.checked
                      ? [...calendar.scheduledHolidayWeekdays, day]
                      : calendar.scheduledHolidayWeekdays.filter(
                          (current) => current !== day,
                        ),
                  })
                }
              />
              {label}
            </label>
          ))}
      </fieldset>
      <p className="hint">
        法定休日は週に1日、必ず置き、所定休日の曜日とは重ねません。曜日の決まりは締めた月の計算にも及ぶため、締めた月がある間は変えられません。
      </p>
      <h3>祝日と会社の休日</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (newHoliday === "") {
            // 日付の欄が空のまま押した時も、何も起きないままにせず、理由を出す
            const message = "足す休日の日付を入れてください。";
            record()({ message, fields: ["holidays"] });
            onError(message);
            return;
          }
          if (
            save({ ...calendar, holidays: [...calendar.holidays, newHoliday] })
          ) {
            setNewHoliday("");
          }
        }}
      >
        <label>
          足す休日
          <input
            type="date"
            value={newHoliday}
            onChange={(event) => setNewHoliday(event.target.value)}
            {...fieldProps("holidays")}
          />
        </label>
        <button type="submit">休日を足す</button>
      </form>
      <label>
        見る年
        <select value={year} onChange={(event) => setYear(event.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>
      </label>
      <ul aria-label={`${year}年の休日`}>
        {shown.map((date) => (
          <li key={date}>
            {date}{" "}
            <button
              type="button"
              onClick={() =>
                save({
                  ...calendar,
                  holidays: calendar.holidays.filter((d) => d !== date),
                })
              }
            >
              {date}を外す
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p>{year}年の休日はありません。</p>}
    </>
  );
}

function LeaveTypesForm({ state, user, onError }: Props) {
  const { leaveTypes } = state.dependencies.repositories.settings.get();
  const [name, setName] = useState("");
  const [paid, setPaid] = useState(true);
  const { record, fieldProps } = useFieldErrors();
  const save = (next: readonly LeaveType[]) => {
    const message = state.run(
      () => saveLeaveTypes(state.dependencies, user, next),
      record(),
    );
    onError(message);
    return message === undefined;
  };

  return (
    <>
      <h3>休暇の種類</h3>
      <ul aria-label="休暇の種類">
        {leaveTypes.map((type) => (
          <li key={type.id}>
            {type.name}（{type.paid ? "有給" : "無給"}）
            {type.id !== annualLeaveTypeId && (
              <button
                type="button"
                onClick={() =>
                  save(leaveTypes.filter(({ id }) => id !== type.id))
                }
              >
                {type.name}を外す
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // 断られた時は、入れた名前を残して直せるようにする
          if (
            save([
              ...leaveTypes,
              { id: state.dependencies.createId(), name, paid },
            ])
          ) {
            setName("");
          }
        }}
      >
        <label>
          足す休暇の名前（必須）
          <input
            value={name}
            aria-required="true"
            onChange={(event) => setName(event.target.value)}
            {...fieldProps("name")}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={paid}
            onChange={(event) => setPaid(event.target.checked)}
          />
          有給
        </label>
        <button type="submit">休暇の種類を足す</button>
      </form>
    </>
  );
}

/**
 * 休息の時間（勤務間インターバル）。前の勤務の退勤から次の出勤まで。足りない日に勤務表で印を付ける
 * 要件 C-07、受け入れ基準 AC-C21、AC-C22、対応表の L-50
 */
function RestIntervalForm({ state, user, onError }: Props) {
  const current = restIntervalOf(
    state.dependencies.repositories.settings.get(),
  );
  const [hours, setHours] = useState(String(current / 60));
  return (
    <>
      <h3>勤務間インターバル</h3>
      <p>
        前の勤務の退勤から次の出勤までの休息が、この時間に足りない日に、勤務表で「休息不足」の印を付けます。0にすると使いません。法律に時間数の決まりは無く、厚生労働省の手引きは9時間と11時間を例に挙げています。
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onError(
            state.run(() =>
              saveRestInterval(
                state.dependencies,
                user,
                Math.round(Number(hours) * 60),
              ),
            ),
          );
        }}
      >
        <label>
          休息の時間（時間）
          <input
            type="number"
            min={0}
            max={24}
            step={0.5}
            value={hours}
            onChange={(event) => setHours(event.target.value)}
          />
        </label>
        <button type="submit">休息の時間を決める</button>
      </form>
    </>
  );
}
