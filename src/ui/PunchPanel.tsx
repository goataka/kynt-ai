import { useEffect, useRef, useState } from "react";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import {
  PunchKind,
  placeMaxLength,
  punchKindLabels,
  WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import { effectivePunchesOf } from "../usecases/attendance";
import { currentMonthOf } from "../usecases/monthly-close";
import { initialPunchLocationOf, recordPunch } from "../usecases/punch";
import { monthlyTimesheetOf } from "../usecases/timesheet";
import { focusAfterPress } from "./focus-in-view";
import { formatMinutes } from "./format";
import { dayLabel, punchStatusOf } from "./punch-status";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 時計を進める間隔。分までしか出さないので、30秒ごとに描き直す */
const clockInterval = 30_000;

/**
 * 打刻した直後に、打刻のボタンを押せなくする長さ。出勤の後は同じ所の大きなボタンが退勤に変わるため、
 * スマートフォンでの二度押しや指の跳ねで、同じ分に退勤が残るのを防ぐ。打刻は消せず、直すには申請と承認が要る。AC-K44
 */
export const doublePressGuard = 2_000;

/**
 * 打刻の画面。開いてすぐ、今の時刻と状態と、次に押す大きなボタンが目に入るようにする
 * 押せないボタンは出さず、今の状態で押せるボタンだけを出す
 * 利用者：P-04 従業員、P-05 シフト・短時間（U-13、U-16）。受け入れ基準 AC-K44
 */
export function PunchPanel({ state, user, onError }: Props) {
  // 最後の打刻の場所で始める。在宅が多い人が毎回選び直さずに済む（PURE P-2、AC-K76）
  const [location, setLocation] = useState<WorkLocation>(() =>
    initialPunchLocationOf(state.dependencies, user.id),
  );
  const [place, setPlace] = useState("");
  // 会社の勤務先の一覧。場所の名前の書き方をそろえる。要件 A-13
  const workSites =
    state.dependencies.repositories.settings.get().workSites ?? [];
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), clockInterval);
    return () => clearInterval(timer);
  }, []);
  const [justPunched, setJustPunched] = useState(false);
  const [done, showDone] = useStatusMessage();
  const justPunchedRef = useRef(false);
  useEffect(() => {
    if (!justPunched) return;
    const timer = setTimeout(() => {
      justPunchedRef.current = false;
      setJustPunched(false);
    }, doublePressGuard);
    return () => clearTimeout(timer);
  }, [justPunched]);
  const now = state.dependencies.now();
  const punches = effectivePunchesOf(state.dependencies, user.id);
  const today = toBusinessDate(now);
  const status = punchStatusOf(punches, today, place.trim() !== "");
  const todays = punches.filter((p) => toBusinessDate(p.punchedAt) === today);
  // 今日と今月の働いた時間。勤務表と同じ計算で、退勤の後に今日の分が入る（使いやすさの目標 T-2、AC-K48）
  const { result: monthResult } = monthlyTimesheetOf(
    state.dependencies,
    user,
    currentMonthOf(state.dependencies),
  );
  const todayMinutes =
    monthResult.days.find((day) => day.date === today)?.actualMinutes ?? 0;

  const todaysHeading = useRef<HTMLHeadingElement>(null);
  // 済んだ文と今日の打刻が描かれてから移す。先に移すと、増えた文で見出しが下がり、狭い幅では下の帯に隠れる。AC-K32
  const [punchCount, setPunchCount] = useState(0);
  useEffect(() => {
    if (punchCount > 0) focusAfterPress(todaysHeading.current);
  }, [punchCount]);

  const punch = (kind: PunchKind, away = false) => {
    if (justPunchedRef.current) return;
    const error = state.run(() =>
      recordPunch(state.dependencies, {
        employeeId: user.id,
        kind,
        location,
        place,
        away,
      }),
    );
    onError(error);
    // 押したボタンは消え、キーボードと読み上げの位置が消える。今日の打刻の見出しへ移す。AC-K32
    if (error === undefined) {
      justPunchedRef.current = true;
      setJustPunched(true);
      // 押した打刻が通ったことを、文でも出す（使いやすさの採点 X-15、AC-K51）
      showDone(
        away
          ? "中抜けの開始を打刻しました。"
          : `${punchKindLabels[kind]}を打刻しました。`,
      );
      // 次の訪問先を入れ直してもらう。前の訪問先が次の訪問や退勤に付かないようにする（AC-A08）
      if (kind === PunchKind.visitStart) setPlace("");
      setPunchCount((count) => count + 1);
    }
  };

  return (
    <section aria-labelledby="punch-heading" className="punch">
      <h2 id="punch-heading">打刻</h2>
      {/* パソコンでは、左に時刻と打刻のボタン、右に今日の打刻と合計を並べる */}
      <div className="punch-main">
        <div className="punch-now">
          <p className="punch-clock">
            <time dateTime={now.toISOString()}>
              {toBusinessTime(now.toISOString())}
            </time>
            <span className="punch-date">{dayLabel(today)}</span>
          </p>
          <p className="punch-state">{status.label}</p>
          {status.continuedFrom && (
            <p className="hint">
              {dayLabel(status.continuedFrom)}
              の出勤から続いています。夜勤でなければ、出勤を押して今日を始め、前の日の退勤は申請のタブの「打刻修正」で足します。
            </p>
          )}
          <label className="punch-location">
            働く場所
            <select
              value={location}
              onChange={(event) =>
                setLocation(event.target.value as WorkLocation)
              }
            >
              {Object.values(WorkLocation).map((value) => (
                <option key={value} value={value}>
                  {workLocationLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="punch-location">
            場所の名前（任意）
            <input
              value={place}
              maxLength={placeMaxLength}
              onChange={(event) => setPlace(event.target.value)}
              aria-describedby="place-hint place-note"
              list={workSites.length === 0 ? undefined : "work-site-options"}
            />
          </label>
          {workSites.length > 0 && (
            <datalist id="work-site-options">
              {workSites.map((site) => (
                <option key={site} value={site} />
              ))}
            </datalist>
          )}
          {/* 書く前に読む決まりだけを欄に添え、残りはボタンの下に置く。スマートフォンの1画面目に打刻のボタンを入れるため（AC-K44） */}
          <p id="place-hint" className="hint">
            利用者の名前は入れず、番号や地名にします。
          </p>
        </div>
        <div className="punch-buttons">
          <button
            type="button"
            className="primary punch-primary"
            disabled={justPunched}
            onClick={() => punch(status.primary)}
          >
            {punchKindLabels[status.primary]}
          </button>
          {status.others.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={justPunched}
              onClick={() => punch(kind)}
            >
              {punchKindLabels[kind]}
            </button>
          ))}
          {/* 私用で仕事を抜ける中抜け。休憩と同じく労働時間に数えず、勤務表で分けて出す。要件 A-12、AC-A12 */}
          {(status.primary === PunchKind.breakStart ||
            status.others.includes(PunchKind.breakStart)) && (
            <button
              type="button"
              disabled={justPunched}
              aria-describedby="away-hint"
              onClick={() => punch(PunchKind.breakStart, true)}
            >
              中抜けの開始
            </button>
          )}
        </div>
        {(status.primary === PunchKind.breakStart ||
          status.others.includes(PunchKind.breakStart)) && (
          <p id="away-hint" className="hint">
            私用で抜ける時は「中抜けの開始」、戻ったら「休憩の終了」を押します。労働時間に入りません。
          </p>
        )}
        <p id="place-note" className="hint">
          {workSites.length > 0 && "場所は一覧から選べます。"}
          訪問先を入れると「訪問の開始」が出ます。
        </p>
        <StatusMessage shown={done} />
        {justPunched && (
          // ボタンを押せない間は、その理由を出す（使いやすさの採点 X-15、AC-K51）
          <p className="punch-wait">
            二度押しを防ぐため、少しの間ボタンを押せません。
          </p>
        )}
      </div>
      <div className="punch-side">
        <h3 ref={todaysHeading} tabIndex={-1}>
          今日の打刻
        </h3>
        {todays.length === 0 && <p>今日はまだ打刻していません。</p>}
        <ul aria-label="今日の打刻" aria-live="polite" className="punch-today">
          {todays.map((p) => (
            <li key={p.id}>
              <span className="punch-today-time">
                {toBusinessTime(p.punchedAt)}
              </span>{" "}
              {punchKindLabels[p.kind]}
              {p.away === true && "（中抜け）"}（
              {workLocationLabels[p.location]}
              {p.place === undefined ? "" : `、${p.place}`}）
            </li>
          ))}
        </ul>
        <dl className="summary-tiles" aria-label="働いた時間">
          <div>
            <dt>今日の実労働</dt>
            {todayMinutes > 0 ? (
              <dd>{formatMinutes(todayMinutes)}</dd>
            ) : (
              <dd className="tile-pending">退勤後に出ます</dd>
            )}
          </div>
          <div>
            <dt>今月の実労働</dt>
            <dd>{formatMinutes(monthResult.actualMinutes)}</dd>
          </div>
          <div>
            <dt>今月の法定外</dt>
            <dd>{formatMinutes(monthResult.legalOvertimeMinutes)}</dd>
          </div>
        </dl>
        <p className="hint">
          押し間違えは、申請のタブの「打刻修正」で直します。
        </p>
      </div>
    </section>
  );
}
