import { Fragment, useState, type FormEvent } from "react";
import { dateInputMax } from "./date-input";
import type { CompanyCalendar, Weekday } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { annualLeaveTypeId, type LeaveType } from "../domain/leave";
import {
  saveCalendar,
  saveLeaveTypes,
  saveRestInterval,
} from "../usecases/settings";
import { restIntervalOf } from "../domain/rest-interval";
import {
  importRuleSettings,
  ruleSettingsFileOf,
  ruleSettingsItems,
} from "../usecases/rule-settings";
import { downloadText } from "./download";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { ChangeNote } from "../domain/rule-change";
import { ConfirmBox } from "./ConfirmBox";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { TwoStepApprovalForm } from "./TwoStepApprovalForm";
import { WorkSitesForm } from "./WorkSitesForm";
import { HourlyAnnualLeaveForm } from "./HourlyAnnualLeaveForm";
import { LongHint } from "./LongHint";
import { DayLabel } from "./DayLabel";
import { SubTabs } from "./SubTabs";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

type FormProps = Props &
  Readonly<{ onDone: (message: string | undefined) => void }>;

/**
 * 外す前の確かめ。休日と休暇の種類を合わせて、いつも1つだけ開く
 * 続けて押すと、上へ詰まった次の行も外れるため（不具合 D-091、AC-K106）
 */
type RemovalProps = Readonly<{
  removing: string | undefined;
  onRemoving: (key: string | undefined) => void;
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

const labelOf = (day: number) =>
  weekdays.find((weekday) => weekday.day === day)?.label ?? "";

/** 画面の中の切り替え。年に何度か開く設定なので、決めることの種類で分ける。要件 K-26、AC-K111 */
const views = {
  holidays: "休日",
  leaveTypes: "休暇の種類",
  restAndApproval: "休息と承認",
  workSites: "勤務先",
  file: "設定ファイル",
} as const;
type View = keyof typeof views;

export function CompanyPanel({ state, user, onError }: Props) {
  // 保存が済んだことを、読み上げにも知らせる。欄は画面に1つにする。AC-K31
  const [status, setStatus] = useStatusMessage();
  // 設定ファイルを読み込んだ後に、各欄を読み込んだ値で出し直す
  const [loaded, setLoaded] = useState(0);
  const [removing, setRemoving] = useState<string>();
  const [view, setView] = useState<View>("holidays");
  const removal = { removing, onRemoving: setRemoving };
  /** 休日か休暇の種類を変えたら、開いていた確かめを畳む */
  const onDone = (message: string | undefined) => {
    setRemoving(undefined);
    setStatus(message);
  };
  const form = { state, user, onError, onDone };
  return (
    <section aria-labelledby="company-heading">
      <h2 id="company-heading">会社のルール</h2>
      <SubTabs
        label="会社のルールの切り替え"
        tabs={views}
        value={view}
        onChange={(to) => {
          setRemoving(undefined);
          setView(to);
        }}
      />
      {/* 書きかけの欄が、切り替えても消えないよう、隠すだけにする */}
      <Fragment key={loaded}>
        <div hidden={view !== "holidays"}>
          <CalendarForm {...form} {...removal} />
        </div>
        <div hidden={view !== "leaveTypes"}>
          <LeaveTypesForm {...form} {...removal} />
          <HourlyAnnualLeaveForm {...form} />
        </div>
        <div hidden={view !== "restAndApproval"}>
          <RestIntervalForm {...form} />
          <TwoStepApprovalForm {...form} />
        </div>
        <div hidden={view !== "workSites"}>
          <WorkSitesForm {...form} />
        </div>
      </Fragment>
      <div hidden={view !== "file"}>
        <RuleSettingsFile
          {...form}
          onDone={(message) => {
            onDone(message);
            if (message !== undefined) setLoaded((count) => count + 1);
          }}
        />
      </div>
      <StatusMessage shown={status} />
    </section>
  );
}

/**
 * 会社のルールの設定ファイル。今のルールを書き出し、自社のルールから作った設定の案を読み込む
 * 勤怠の記録は変えない。要件 K-28、受け入れ基準 AC-K62、AC-K63
 */
function RuleSettingsFile({ state, user, onError, onDone }: FormProps) {
  const [note, setNote] = useState<ChangeNote>({});
  const [file, setFile] = useState<File | undefined>();
  const exportFile = () => {
    downloadText(
      "会社のルール.json",
      ruleSettingsFileOf(state.dependencies),
      "application/json",
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      onError("読み込む設定ファイルを選んでください。");
      return;
    }
    const json = await file.text();
    let changed: string[] = [];
    const message = state.run(() => {
      changed = importRuleSettings(state.dependencies, user, json, note);
    });
    onError(message);
    if (message !== undefined) {
      onDone(undefined);
      return;
    }
    setNote({});
    onDone(
      changed.length === 0
        ? "設定ファイルのルールは、今のルールと同じでした。何も変えていません。"
        : `設定ファイルから、${changed.join("、")}を変えました。勤怠の記録は変えていません。`,
    );
  };
  return (
    <form onSubmit={(event) => void submit(event)}>
      <h3>会社のルールの設定ファイル</h3>
      <LongHint summary="会社のルールだけをJSONのファイルで書き出し、読み込みます。勤怠の記録は変わりません。">
        {`対象は${Object.values(ruleSettingsItems).join("、")}です。書き出したファイルを直したものや、自社の就業規則から作った設定の案を、試しに入れられます。ファイルに書いた項目だけが変わり、画面で登録する時と同じ確かめを通ります。1つでも入れられない項目があれば、何も変えません。`}
      </LongHint>
      <button type="button" className="secondary" onClick={exportFile}>
        今のルールを書き出す
      </button>
      <label>
        読み込む設定ファイル
        <input
          type="file"
          accept=".json,application/json"
          onChange={(event) => setFile(event.target.files?.[0])}
        />
      </label>
      <ChangeNoteFields
        subject="設定ファイルでのルール"
        note={note}
        onChange={setNote}
      />
      <button type="submit" className="secondary">
        設定ファイルを読み込む
      </button>
    </form>
  );
}

/** 一覧の行を外すボタン。押すと、何を外すかを確かめる欄に替わる */
function RemoveButton({
  label,
  text,
  isAsking,
  onAsk,
  onCancel,
  onRemove,
}: Readonly<{
  label: string;
  text: string;
  isAsking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onRemove: () => void;
}>) {
  return isAsking ? (
    <ConfirmBox
      confirmLabel="外すのを確定する"
      onConfirm={onRemove}
      onCancel={onCancel}
    >
      <p>{text}</p>
    </ConfirmBox>
  ) : (
    <button type="button" aria-label={label} onClick={onAsk}>
      外す
    </button>
  );
}

function CalendarForm({
  state,
  user,
  onError,
  onDone,
  removing,
  onRemoving,
}: FormProps & RemovalProps) {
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
  const shown = calendar.holidays
    .filter((date) => date.startsWith(year))
    .toSorted();
  const months = [...new Set(shown.map((date) => date.slice(0, 7)))];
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
      <fieldset className="weekday-choices">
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
            max={dateInputMax}
            value={newHoliday}
            onChange={(event) => setNewHoliday(event.target.value)}
            {...fieldProps("holidays")}
          />
        </label>
        <button type="submit">休日を足す</button>
      </form>
      <label>
        見る年
        <select
          value={year}
          onChange={(event) => {
            onRemoving(undefined);
            setYear(event.target.value);
          }}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>
      </label>
      <ul className="holiday-months" aria-label={`${year}年の休日`}>
        {months.map((month) => (
          <li key={month}>
            <span className="holiday-month">{Number(month.slice(5))}月</span>
            <ul className="holiday-days">
              {shown
                .filter((date) => date.startsWith(month))
                .map((date) => (
                  <li key={date} data-asking={removing === date || undefined}>
                    <DayLabel date={date} />
                    <RemoveButton
                      label={`${date}を外す`}
                      text={`${date}を会社の休日から外します。`}
                      isAsking={removing === date}
                      onAsk={() => onRemoving(date)}
                      onCancel={() => onRemoving(undefined)}
                      onRemove={() =>
                        save(
                          {
                            ...calendar,
                            holidays: calendar.holidays.filter(
                              (d) => d !== date,
                            ),
                          },
                          `${date}を休日から外しました。`,
                        )
                      }
                    />
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p>{year}年の休日はありません。</p>}
    </>
  );
}

/**
 * 勤務間インターバル（休息の時間）。前の勤務の退勤から次の出勤まで。足りない日に勤務表で「休息不足」の印を付ける
 * 要件 C-07、受け入れ基準 AC-C21、AC-C22、対応表の L-50
 */
function RestIntervalForm({ state, user, onError, onDone }: FormProps) {
  const current = restIntervalOf(
    state.dependencies.repositories.settings.get(),
  );
  const [hours, setHours] = useState(String(current / 60));
  const [note, setNote] = useState<ChangeNote>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const minutes = hours === "" ? Number.NaN : Math.round(Number(hours) * 60);
    const message = state.run(() => {
      changed = saveRestInterval(state.dependencies, user, minutes, note);
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : !changed
          ? "勤務間インターバルは変わっていません。"
          : minutes === 0
            ? "勤務間インターバルを使わないようにしました。"
            : `勤務間インターバルを${minutes / 60}時間にしました。`,
    );
  };
  return (
    <form onSubmit={submit}>
      <h3>勤務間インターバル</h3>
      <LongHint
        summary={
          "退勤から次の出勤までの休息がこの時間に足りない日に、勤務表で「休息不足」の印を付けます。0にすると使いません。"
        }
      >
        法律に時間数の決まりは無く、厚生労働省の手引きは9時間と11時間を例に挙げています（労働時間等設定改善法第2条の努力義務）。
      </LongHint>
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
      <ChangeNoteFields
        subject="勤務間インターバル"
        note={note}
        onChange={setNote}
      />
      <button type="submit" className="secondary">
        休息の時間を決める
      </button>
    </form>
  );
}

function LeaveTypesForm({
  state,
  user,
  onError,
  onDone,
  removing,
  onRemoving,
}: FormProps & RemovalProps) {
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
              <RemoveButton
                label={`${type.name}を外す`}
                text={`${type.name}を休暇の種類から外します。`}
                isAsking={removing === type.id}
                onAsk={() => onRemoving(type.id)}
                onCancel={() => onRemoving(undefined)}
                onRemove={() =>
                  save(
                    leaveTypes.filter(({ id }) => id !== type.id),
                    `${type.name}を外しました。`,
                  )
                }
              />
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
