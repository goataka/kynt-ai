import { useState } from "react";
import type { CompanyCalendar, Weekday } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { annualLeaveTypeId, type LeaveType } from "../domain/leave";
import { saveCalendar, saveLeaveTypes } from "../usecases/settings";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { ChangeNote } from "../domain/rule-change";
import { StatusMessage, useStatusMessage } from "./StatusMessage";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

type FormProps = Props &
  Readonly<{ onDone: (message: string | undefined) => void }>;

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

const labelOf = (day: number) =>
  weekdays.find((weekday) => weekday.day === day)?.label ?? "";

export function CompanyPanel({ state, user, onError }: Props) {
  // 保存が済んだことを、読み上げにも知らせる。欄は画面に1つにする。AC-K31
  const [status, setStatus] = useStatusMessage();
  return (
    <section aria-labelledby="company-heading">
      <h2 id="company-heading">休日と休暇の種類</h2>
      <CalendarForm
        state={state}
        user={user}
        onError={onError}
        onDone={setStatus}
      />
      <LeaveTypesForm
        state={state}
        user={user}
        onError={onError}
        onDone={setStatus}
      />
      <StatusMessage shown={status} />
    </section>
  );
}

function CalendarForm({ state, user, onError, onDone }: FormProps) {
  const { calendar } = state.dependencies.repositories.settings.get();
  const [note, setNote] = useState<ChangeNote>({});
  const [newHoliday, setNewHoliday] = useState("");
  const [year, setYear] = useState(
    state.dependencies.now().getFullYear().toString(),
  );
  const { record, fieldProps } = useFieldErrors();
  const save = (next: CompanyCalendar, done: string) => {
    const message = state.run(
      () => saveCalendar(state.dependencies, user, next, note),
      record(),
    );
    onError(message);
    if (message === undefined) setNote({});
    onDone(message === undefined ? done : undefined);
    return message === undefined;
  };
  const shown = calendar.holidays.filter((date) => date.startsWith(year));
  const years = [
    ...new Set([year, ...calendar.holidays.map((date) => date.slice(0, 4))]),
  ].sort();

  return (
    <>
      <h3>休日の決まり</h3>
      <ChangeNoteFields subject="休日" note={note} onChange={setNote} />
      <label>
        法定休日の曜日
        <select
          value={calendar.legalHolidayWeekday}
          onChange={(event) =>
            save(
              {
                ...calendar,
                legalHolidayWeekday: Number(event.target.value) as Weekday,
              },
              `法定休日を${labelOf(Number(event.target.value))}にしました。`,
            )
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
                  save(
                    {
                      ...calendar,
                      scheduledHolidayWeekdays: event.target.checked
                        ? [...calendar.scheduledHolidayWeekdays, day]
                        : calendar.scheduledHolidayWeekdays.filter(
                            (current) => current !== day,
                          ),
                    },
                    event.target.checked
                      ? `${label}を所定休日にしました。`
                      : `${label}を所定休日から外しました。`,
                  )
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
            save(
              { ...calendar, holidays: [...calendar.holidays, newHoliday] },
              `${newHoliday}を休日に足しました。`,
            )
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
                save(
                  {
                    ...calendar,
                    holidays: calendar.holidays.filter((d) => d !== date),
                  },
                  `${date}を休日から外しました。`,
                )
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

function LeaveTypesForm({ state, user, onError, onDone }: FormProps) {
  const { leaveTypes } = state.dependencies.repositories.settings.get();
  const [note, setNote] = useState<ChangeNote>({});
  const [name, setName] = useState("");
  const [paid, setPaid] = useState(true);
  const { record, fieldProps } = useFieldErrors();
  const save = (next: readonly LeaveType[], done: string) => {
    const message = state.run(
      () => saveLeaveTypes(state.dependencies, user, next, note),
      record(),
    );
    onError(message);
    if (message === undefined) setNote({});
    onDone(message === undefined ? done : undefined);
    return message === undefined;
  };

  return (
    <>
      <h3>休暇の種類</h3>
      <ChangeNoteFields subject="休暇の種類" note={note} onChange={setNote} />
      <ul aria-label="休暇の種類">
        {leaveTypes.map((type) => (
          <li key={type.id}>
            {type.name}（{type.paid ? "有給" : "無給"}）
            {type.id !== annualLeaveTypeId && (
              <button
                type="button"
                onClick={() =>
                  save(
                    leaveTypes.filter(({ id }) => id !== type.id),
                    `${type.name}を外しました。`,
                  )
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
            save(
              [
                ...leaveTypes,
                { id: state.dependencies.createId(), name, paid },
              ],
              `${name}を足しました。`,
            )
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
        <button type="submit" className="secondary">
          休暇の種類を足す
        </button>
      </form>
    </>
  );
}
