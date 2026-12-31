import { leaveTextOn } from "../usecases/leave-text";
import { HealthInterviewRequestSection } from "./HealthInterviewPanel";
import { dateInputMax } from "./date-input";
import { workDateGroupsOf } from "../usecases/work-dates";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  fromBusinessDateTime,
  isDateText,
  timeOnWorkDate,
  toBusinessDate,
} from "../domain/business-date";
import { addDays } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import {
  PunchKind,
  punchKindLabels,
  WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import {
  RequestKind,
  requestKindLabels,
  type AttendanceRequest,
  type CorrectedPunch,
} from "../domain/request";
import { annualLeaveTypeId, LeaveUnit, leaveUnitLabels } from "../domain/leave";
import {
  familyLeaveAmountText,
  isFamilyLeaveType,
} from "../domain/family-leave";
import { compensatorySourcesOf } from "../domain/substitute-holiday";
import { pastSwapDayNoteOf } from "../usecases/substitute-holiday";
import { leaveSummaryOf } from "../usecases/leave";
import {
  familyLeaveDayHoursOn,
  familyLeaveSummaryOf,
} from "../usecases/family-leave";
import {
  breakCrossesMidnight,
  clockInStateOf,
  correctionDayOf,
  proxyTargetsOf,
  submitRequest,
} from "../usecases/requests";
import type { AppState } from "./useAppState";
import { AnnualLeaveRemaining } from "./AnnualLeaveRemaining";
import { useRepeatedSubmit } from "./useRepeatedSubmit";
import { useFieldErrors } from "./field-error";
import { DayLabel } from "./DayLabel";
import { focusAfterPress } from "./focus-in-view";
import { OwnRequests, resubmitButtonId } from "./OwnRequests";
import {
  emptyDraft,
  requestDraftOf,
  type CorrectionForm,
} from "./request-draft";
import { StatusMessage, useStatusMessage } from "./StatusMessage";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 知らせから開いた時の、打刻修正の日。退勤を足す形で開く（X-09、使いやすさの目標 T-5） */
  correctionDate?: string | undefined;
  /** 勤務表の要確認の日から開いた時の、申請の日と種類（PURE の P-6、AC-K73） */
  prefill?: RequestPrefill | undefined;
}>;

/**
 * 勤務表の要確認の日や、休暇の画面から進んだ時に入れておく、申請の日と種類（PURE の P-6、AC-K73、AC-K92）
 * 決まった始業や終業の時刻は、時刻の欄に入れず、参考として文字で見せるだけにする。
 * 入れておくとそのまま申請され、実際より短い労働時間が残るおそれがあるため（労働時間の適正な把握のガイドライン）
 */
export type RequestPrefill = Readonly<{
  date: string;
  kind: "punchCorrection" | "overtime" | "holidayWork" | "leave";
  punchKind?: "clockIn" | "clockOut" | "breakStart" | undefined;
  scheduledTime?: string | undefined;
}>;

function toCorrectedPunch(
  targetDate: string,
  form: Omit<CorrectionForm, "nextDay"> & Readonly<{ nextDay: boolean }>,
): CorrectedPunch {
  return {
    kind: form.kind,
    location: form.location,
    punchedAt: fromBusinessDateTime(
      `${form.nextDay ? addDays(targetDate, 1) : targetDate}T${form.time}`,
    ),
    replacesPunchId: form.replacesPunchId || undefined,
  };
}

type FormProps = Props &
  Readonly<{
    /** 差し戻された申請。欄に前の中身を入れて、直して出し直す（AC-D38） */
    original: AttendanceRequest | undefined;
    onCancelResubmit: () => void;
    onSubmit: () => void;
    onDone: (message: string | undefined) => void;
  }>;

function RequestForm({
  state,
  user,
  onError,
  correctionDate,
  prefill,
  original,
  onCancelResubmit,
  onSubmit,
  onDone,
}: FormProps) {
  const { dependencies } = state;
  const [draft] = useState(() =>
    original === undefined
      ? emptyDraft
      : requestDraftOf(dependencies, original),
  );
  const [kind, setKind] = useState<RequestKind>(
    original !== undefined
      ? original.kind
      : prefill !== undefined
        ? RequestKind[prefill.kind]
        : correctionDate === undefined
          ? RequestKind.overtime
          : RequestKind.punchCorrection,
  );
  const [targetDate, setTargetDate] = useState(
    original?.targetDate ??
      prefill?.date ??
      correctionDate ??
      toBusinessDate(dependencies.now()),
  );
  const [reason, setReason] = useState(original?.reason ?? "");
  // 自分で入れた日は、申請の種類を変えた時に空にする。前の種類の日のまま出さないように（PURE の P-5、AC-K79）
  // 勤務表の「申請へ」から入れた日と、最初の今日の日は残す
  const [dateTouched, setDateTouched] = useState(false);
  const [dateCleared, setDateCleared] = useState(false);
  const changeKind = (next: RequestKind) => {
    setKind(next);
    if (dateTouched && targetDate !== prefill?.date) {
      setTargetDate("");
      setDateCleared(true);
    }
    setDateTouched(false);
  };
  const firstPunchKind =
    prefill?.punchKind !== undefined
      ? PunchKind[prefill.punchKind]
      : correctionDate === undefined
        ? PunchKind.clockIn
        : PunchKind.clockOut;
  const [enteredCorrection, setCorrection] = useState<CorrectionForm>(
    original === undefined
      ? { ...draft.correction, kind: firstPunchKind }
      : draft.correction,
  );
  // 休憩の始まりと一緒に直す、休憩の終わりの時刻。空なら始まりだけを直す（AC-D33）
  const [breakEndTime, setBreakEndTime] = useState(draft.breakEndTime);
  const [leave, setLeave] = useState(draft.leave);
  const [plannedHours, setPlannedHours] = useState(draft.plannedHours);
  const [plannedRestMinutes, setPlannedRestMinutes] = useState(
    draft.plannedRestMinutes,
  );
  const [swapDate, setSwapDate] = useState(draft.swapDate);
  const [sourceRequestId, setSourceRequestId] = useState(draft.sourceRequestId);
  const { record, fieldProps } = useFieldErrors();
  const isCorrection = kind === RequestKind.punchCorrection;
  const isWork =
    kind === RequestKind.overtime || kind === RequestKind.holidayWork;
  const isLeave = kind === RequestKind.leave;
  const isSwap = kind === RequestKind.holidaySwap;
  const isCompensatory = kind === RequestKind.compensatoryLeave;
  const { leaveTypes, hourlyAnnualLeaveAgreement } =
    dependencies.repositories.settings.get();
  // 時間単位を選べる種類。子の看護等休暇と介護休暇と、労使協定のある会社の年次有給休暇。AC-E38、AC-E41
  const canUseHours = (typeId: string) =>
    isFamilyLeaveType(typeId) ||
    (typeId === annualLeaveTypeId && hourlyAnnualLeaveAgreement !== undefined);
  // 承認者と人事・労務は、本人に代わって申請できる。要件 D-11、AC-D26
  const proxyTargets = proxyTargetsOf(dependencies, user.id);
  const [applicantId, setApplicantId] = useState(user.id);
  const applicant = proxyTargets.find(({ id }) => id === applicantId) ?? user;
  const isProxy = applicant.id !== user.id;
  const leaveSummary = leaveSummaryOf(dependencies, applicant);
  // 勤務の日（始業した日）の打刻。0時を越えた退勤も、始業した日の打刻として選べる（C-04、新-54）
  const originals =
    workDateGroupsOf(
      dependencies,
      applicant.id,
      dependencies.repositories.punches.listByEmployee(applicant.id),
    ).get(targetDate) ?? [];
  const replacedPunch = originals.find(
    (p) => p.id === enteredCorrection.replacesPunchId,
  );
  // 日や人を変えて一覧に無くなった打刻は、置き換えない。画面に「なし」と出しながら、前の日の打刻を消さないように（不具合 D-105）
  const correction = {
    ...enteredCorrection,
    replacesPunchId: replacedPunch?.id ?? "",
  };
  const correctionDay =
    isCorrection && isDateText(targetDate) && correction.time !== ""
      ? correctionDayOf(
          dependencies,
          applicant.id,
          targetDate,
          {
            kind: correction.kind,
            location: correction.location,
            time: correction.time,
            replacesPunchId: correction.replacesPunchId || undefined,
          },
          correction.nextDay,
        )
      : undefined;
  // 時刻を入れる前は、置き換える打刻の日を引き継ぐ
  const nextDay =
    correctionDay?.nextDay ??
    correction.nextDay ??
    (replacedPunch !== undefined &&
      toBusinessDate(replacedPunch.punchedAt) > targetDate);
  const punchDate =
    nextDay && isDateText(targetDate) ? addDays(targetDate, 1) : targetDate;
  // 休憩の間に0時を越えた時は、終わりだけが次の日になる
  const breakEndsNextDay =
    nextDay || breakCrossesMidnight(correction.time, breakEndTime);
  /** 日をまたぐ時と、対象の日に出勤が無い時だけ、直す日時と入る勤務の日を出す */
  const correctionDayNote = () => {
    if (correctionDay === undefined) return undefined;
    const { workDate } = correctionDay;
    const what = `${punchDate} ${correction.time} の${punchKindLabels[correction.kind]}です。`;
    if (nextDay && workDate !== targetDate)
      return `${what}${targetDate} の勤務には入りません。今の打刻を直す時は「置き換える打刻」で選びます。`;
    if (nextDay || workDate !== targetDate)
      return `${what}${workDate} の勤務に入ります。`;
    if (correction.kind !== PunchKind.clockIn) {
      const clockIn = clockInStateOf(dependencies, applicant.id, targetDate);
      if (clockIn === "none")
        return `${targetDate} には出勤の打刻がありません。`;
      if (clockIn === "pending")
        return `${targetDate} の出勤の打刻修正は、まだ承認されていません。`;
    }
    if (
      correction.kind === PunchKind.breakStart &&
      breakEndTime !== "" &&
      breakEndsNextDay
    )
      return `休憩の終わりは ${addDays(targetDate, 1)} ${breakEndTime} です。`;
    return undefined;
  };
  const dayNote = correctionDayNote();
  const nameOfEmployee = (id: string) =>
    dependencies.repositories.employees.list().find((e) => e.id === id)?.name ??
    id;
  const mine = dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === user.id);
  const applicantRequests = isProxy
    ? dependencies.repositories.requests
        .list()
        .filter((r) => r.applicantId === applicant.id)
    : mine;
  const sources = compensatorySourcesOf(applicantRequests);
  const pastSwapDayNote = isSwap
    ? pastSwapDayNoteOf(dependencies, {
        applicantId: applicant.id,
        targetDate,
        swapDate,
      })
    : undefined;

  const { isRepeated, remember } = useRepeatedSubmit();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // 理由は送れた後に空にするので、比べる中身に入れない
    const content = {
      applicantId: applicant.id,
      kind,
      targetDate,
      correction,
      breakEndTime,
      leave,
      plannedHours,
      plannedRestMinutes,
      swapDate,
      sourceRequestId,
    };
    if (reason === "" && isRepeated(content)) return;
    onSubmit();
    // 時刻を作るのも確かめの中で行う。無い日付だと時刻を作る所で例外になり、知らせが出ないため。D-052、AC-D30
    const error = state.run(
      () =>
        submitRequest(dependencies, {
          applicantId: applicant.id,
          proxyId: isProxy ? user.id : undefined,
          resubmitsId: isProxy ? undefined : original?.id,
          kind,
          targetDate,
          reason,
          correctedPunch: isCorrection
            ? isDateText(targetDate) && correction.time !== ""
              ? toCorrectedPunch(targetDate, { ...correction, nextDay })
              : undefined
            : undefined,
          breakEndPunch:
            isCorrection &&
            correction.kind === PunchKind.breakStart &&
            isDateText(targetDate) &&
            breakEndTime !== ""
              ? {
                  ...toCorrectedPunch(targetDate, {
                    ...correction,
                    time: breakEndTime,
                    nextDay: breakEndsNextDay,
                  }),
                  kind: PunchKind.breakEnd,
                  replacesPunchId: undefined,
                }
              : undefined,
          leave: isLeave ? leave : undefined,
          plannedMinutes: isWork
            ? Number(plannedHours) * 60 + Number(plannedRestMinutes)
            : undefined,
          swapDate: isSwap ? swapDate : undefined,
          sourceRequestId: isCompensatory
            ? sourceRequestId || sources[0]?.id
            : undefined,
        }),
      record(),
    );
    onError(error);
    onDone(
      error === undefined
        ? isProxy
          ? `${applicant.name}さんの代わりに申請しました。`
          : "申請しました。"
        : undefined,
    );
    if (!error) {
      setReason("");
      remember(content);
    }
  };

  return (
    <form onSubmit={submit}>
      {original !== undefined && !isProxy && (
        <ResubmitNote
          original={original}
          decider={
            original.deciderId === undefined
              ? undefined
              : nameOfEmployee(original.deciderId)
          }
          onCancel={onCancelResubmit}
        />
      )}
      {proxyTargets.length > 0 && (
        <>
          <label>
            誰の申請か
            <select
              value={applicant.id}
              onChange={(e) => {
                setApplicantId(e.target.value);
                setCorrection({ ...correction, nextDay: undefined });
              }}
              aria-describedby="proxy-hint"
            >
              <option value={user.id}>自分</option>
              {proxyTargets.map((e) => (
                <option key={e.id} value={e.id}>
                  {`${e.name}（${e.id}）の代わりに`}
                </option>
              ))}
            </select>
          </label>
          <p id="proxy-hint" className="hint">
            部下や従業員が打刻や申請を忘れた時に、本人に代わって申請できます。代わりに申請したことは、申請と監査ログに残り、承認する人にも出ます。
          </p>
        </>
      )}
      <label>
        申請の種類
        <select
          value={kind}
          onChange={(e) => changeKind(e.target.value as RequestKind)}
        >
          {Object.values(RequestKind).map((value) => (
            <option key={value} value={value}>
              {requestKindLabels[value]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {isSwap ? "出勤日にする休日" : isCompensatory ? "代休の日" : "対象の日"}
        <input
          type="date"
          max={dateInputMax}
          value={targetDate}
          onChange={(e) => {
            setTargetDate(e.target.value);
            setCorrection({ ...correction, nextDay: undefined });
            setDateTouched(true);
            setDateCleared(false);
          }}
          required
          {...fieldProps("targetDate")}
        />
      </label>
      {dateCleared && targetDate === "" && (
        <p className="hint" role="status">
          申請の種類を変えたので、日を入れ直してください。
        </p>
      )}
      {isSwap && (
        <fieldset>
          <legend>振替休日</legend>
          <p className="hint">
            休日を出勤日にし、代わりに出勤日を休みにします。休日の前の日までに承認されると、休日に働いた時間は休日の労働になりません。週40時間を超えた分は法定外です。どちらの週にも休日を1日以上残してください。
          </p>
          <label>
            休みにする出勤日
            <input
              type="date"
              max={dateInputMax}
              value={swapDate}
              onChange={(e) => setSwapDate(e.target.value)}
              required
            />
          </label>
          {pastSwapDayNote && (
            <p role="note" aria-label="休みにする日の注意">
              {pastSwapDayNote}
            </p>
          )}
        </fieldset>
      )}
      {isCompensatory && (
        <fieldset>
          <legend>代休</legend>
          <p className="hint">
            休日に働いた後で、代わりに出勤日に休みます。休日に働いた時間は休日の労働のまま数えます。年次有給休暇は使いません。
          </p>
          <label>
            元の休日出勤
            <select
              value={sourceRequestId}
              onChange={(e) => setSourceRequestId(e.target.value)}
            >
              {sources.length === 0 && (
                <option value="">承認された休日出勤がありません</option>
              )}
              {sources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.targetDate}の休日出勤
                </option>
              ))}
            </select>
          </label>
        </fieldset>
      )}
      {isCorrection && (
        <fieldset>
          <legend>正しい打刻</legend>
          <label>
            打刻の種類
            <select
              value={correction.kind}
              onChange={(e) => {
                setCorrection({
                  ...correction,
                  kind: e.target.value as PunchKind,
                });
              }}
            >
              {Object.values(PunchKind).map((value) => (
                <option key={value} value={value}>
                  {punchKindLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <label>
            時刻
            <input
              type="time"
              value={correction.time}
              onChange={(e) =>
                setCorrection({ ...correction, time: e.target.value })
              }
              required
              {...fieldProps("correctedPunch", {
                hint: "corrected-time-hint",
              })}
            />
          </label>
          <p className="hint" id="corrected-time-hint">
            実際に働いた時刻を入れてください。元の打刻は消えずに残ります。
            {prefill?.scheduledTime !== undefined &&
              prefill.date === targetDate &&
              `決まった時刻は ${prefill.scheduledTime} です（参考）。`}
          </p>
          {correction.kind === PunchKind.breakStart && (
            <>
              <label>
                休憩の終わりの時刻
                <input
                  type="time"
                  value={breakEndTime}
                  onChange={(e) => setBreakEndTime(e.target.value)}
                  {...fieldProps("breakEndPunch", {
                    hint: "break-end-hint",
                  })}
                />
              </label>
              <p
                className="hint"
                id="break-end-hint"
                role="note"
                aria-label="休憩の打刻修正の注意"
              >
                休憩の終わりも忘れた時は、終わりの時刻も入れると、1つの申請で両方を直せます。休憩不足は、休憩の開始と終了の両方がそろい、承認されると消えます。
              </p>
            </>
          )}
          {correction.kind === PunchKind.breakEnd && (
            <p className="hint" role="note" aria-label="休憩の打刻修正の注意">
              休憩の始まりも忘れた時は、打刻の種類を「休憩開始」にすると、始まりと終わりを1つの申請で直せます。休憩不足は、休憩の開始と終了の両方がそろい、承認されると消えます。
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={nextDay}
              onChange={(e) =>
                setCorrection({ ...correction, nextDay: e.target.checked })
              }
            />
            次の日の打刻（0時を越えた退勤など）
          </label>
          {dayNote !== undefined && (
            <p role="status" aria-label="直す打刻の日">
              {dayNote}
            </p>
          )}
          <label>
            置き換える打刻
            <select
              value={correction.replacesPunchId}
              onChange={(e) => {
                // 置き換える時は、元の打刻の種類と場所を引き継ぐ。次の日かは見立て直す。選び直せる
                const replaced = originals.find((p) => p.id === e.target.value);
                setCorrection({
                  ...correction,
                  replacesPunchId: e.target.value,
                  kind: replaced?.kind ?? correction.kind,
                  location: replaced?.location ?? correction.location,
                  nextDay: undefined,
                });
              }}
            >
              <option value="">なし（打刻を足す）</option>
              {originals.map((p) => (
                <option key={p.id} value={p.id}>
                  {timeOnWorkDate(p.punchedAt, targetDate)}{" "}
                  {punchKindLabels[p.kind]}（{workLocationLabels[p.location]}）
                </option>
              ))}
            </select>
          </label>
          <label>
            働く場所
            <select
              value={correction.location}
              onChange={(e) =>
                setCorrection({
                  ...correction,
                  location: e.target.value as WorkLocation,
                })
              }
            >
              {Object.values(WorkLocation).map((value) => (
                <option key={value} value={value}>
                  {workLocationLabels[value]}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
      )}
      {isWork && (
        <fieldset>
          <legend>予定の時間</legend>
          <label>
            時間
            <input
              type="number"
              min={0}
              value={plannedHours}
              onChange={(e) => setPlannedHours(e.target.value)}
              required
              {...fieldProps("plannedMinutes")}
            />
          </label>
          <label>
            分
            <input
              type="number"
              min={0}
              max={59}
              value={plannedRestMinutes}
              onChange={(e) => setPlannedRestMinutes(e.target.value)}
              required
              {...fieldProps("plannedMinutes")}
            />
          </label>
        </fieldset>
      )}
      {isLeave && (
        <fieldset>
          <legend>休暇</legend>
          <label>
            休暇の種類
            <select
              value={leave.typeId}
              onChange={(e) =>
                // 時間単位を選べない種類に変えた時は、全日に戻す
                setLeave(
                  leave.unit === LeaveUnit.hours && !canUseHours(e.target.value)
                    ? { typeId: e.target.value, unit: LeaveUnit.full }
                    : { ...leave, typeId: e.target.value },
                )
              }
              {...fieldProps("leave")}
            >
              {leaveTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            単位
            <select
              value={leave.unit}
              onChange={(e) => {
                const unit = e.target.value as LeaveUnit;
                setLeave({
                  typeId: leave.typeId,
                  unit,
                  ...(unit === LeaveUnit.hours
                    ? { hours: leave.hours ?? 1 }
                    : {}),
                });
              }}
            >
              {Object.values(LeaveUnit)
                // 時間単位は、子の看護等休暇と介護休暇と、協定のある会社の年休だけ。AC-E38、AC-E41
                .filter(
                  (unit) =>
                    unit !== LeaveUnit.hours || canUseHours(leave.typeId),
                )
                .map((unit) => (
                  <option key={unit} value={unit}>
                    {unit === LeaveUnit.hours
                      ? leaveUnitLabels[unit]
                      : leaveTextOn(dependencies, applicant.id, targetDate, {
                          unit,
                        })}
                  </option>
                ))}
            </select>
          </label>
          {leave.unit === LeaveUnit.hours && (
            <label>
              時間数（1時間ずつ）
              <input
                type="number"
                min={1}
                step={1}
                value={Number.isNaN(leave.hours) ? "" : (leave.hours ?? 1)}
                onChange={(e) =>
                  setLeave({ ...leave, hours: e.target.valueAsNumber })
                }
                {...fieldProps("leave")}
              />
            </label>
          )}
          {/* 選んだ休暇の種類の残りを出す。子の看護等休暇と介護休暇に、年休の残りを出さない。D-049、AC-E42 */}
          {isFamilyLeaveType(leave.typeId) ? (
            <FamilyLeaveRemaining
              status={familyLeaveSummaryOf(dependencies, applicant).find(
                ({ typeId }) => typeId === leave.typeId,
              )}
            />
          ) : leave.typeId === annualLeaveTypeId ? (
            <AnnualLeaveRemaining
              summary={leaveSummary}
              dayHours={familyLeaveDayHoursOn(
                dependencies,
                applicant,
                toBusinessDate(dependencies.now()),
              )}
            />
          ) : null}
        </fieldset>
      )}
      <label>
        理由{isCorrection && "（必須）"}
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required={isCorrection}
          {...fieldProps("reason")}
        />
      </label>
      <button type="submit">申請する</button>
    </form>
  );
}

/** 何を出し直すかと、差し戻した人の文。欄を直す間、読み返せるように欄の上に置く */
function ResubmitNote({
  original,
  decider,
  onCancel,
}: Readonly<{
  original: AttendanceRequest;
  decider: string | undefined;
  onCancel: () => void;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // スマートフォンでは欄が一覧の上にあるので、見える所まで送る
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="出し直す申請"
      className="resubmit-note"
    >
      <p>
        <DayLabel date={original.targetDate} />の
        {requestKindLabels[original.kind]}
        を、直して出し直します。前の申請は、差し戻しのまま残ります。
      </p>
      {original.decisionComment && (
        <p>
          {decider}さんから：<strong>{original.decisionComment}</strong>
        </p>
      )}
      <button type="button" onClick={onCancel}>
        出し直すのをやめる
      </button>
    </div>
  );
}

export function RequestPanel(props: Props) {
  const { state, user, onError } = props;
  // 押すたびに番号を変え、欄を作り直して前の中身を入れる
  const [resubmit, setResubmit] = useState<
    Readonly<{ original: AttendanceRequest | undefined; n: number }>
  >({ original: undefined, n: 0 });
  const [withdrawing, setWithdrawing] = useState<string>();
  const [status, setStatus] = useStatusMessage();
  const openForm = (original: AttendanceRequest | undefined) => {
    setWithdrawing(undefined);
    setStatus(undefined);
    onError(undefined);
    setResubmit(({ n }) => ({ original, n: n + 1 }));
  };
  const cancel = () => {
    const id = resubmit.original?.id;
    openForm(undefined);
    if (id !== undefined)
      focusAfterPress(document.getElementById(resubmitButtonId(id)));
  };
  return (
    <section aria-labelledby="request-heading">
      <h2 id="request-heading">申請</h2>
      <div className="request-layout">
        <div>
          <RequestForm
            {...props}
            key={resubmit.n}
            original={resubmit.original}
            onCancelResubmit={cancel}
            onSubmit={() => setWithdrawing(undefined)}
            onDone={(message) => {
              setStatus(message);
              // 出し直せたら、何を出し直すかの文だけを外す。欄は残し、キーボードの位置を動かさない
              if (message !== undefined)
                setResubmit(({ n }) => ({ original: undefined, n }));
            }}
          />
          <StatusMessage shown={status} />
        </div>
        <OwnRequests
          state={state}
          user={user}
          onError={onError}
          onDone={setStatus}
          onResubmit={openForm}
          withdrawing={withdrawing}
          onWithdrawing={setWithdrawing}
        />
      </div>
      <HealthInterviewRequestSection
        state={state}
        user={user}
        onError={onError}
      />
    </section>
  );
}

/** 子の看護等休暇と介護休暇の、今の年度の残り。対象の人が0人なら、申請できないことを出す。D-049、AC-E42 */
function FamilyLeaveRemaining({
  status,
}: Readonly<{
  status: ReturnType<typeof familyLeaveSummaryOf>[number] | undefined;
}>) {
  if (status === undefined) {
    return (
      <p className="hint">
        対象の子や家族の人数が0人のため、この休暇は取れません。人数は、人事・労務が従業員の管理のタブで入れます。
      </p>
    );
  }
  return (
    <p className="hint" aria-label="この休暇の残り">
      {status.first}から{status.last}の年度の残り：
      {familyLeaveAmountText(status.remainingHours, status.dayHours)}
      （年度に{status.days}日、承認済みの予定を含む）
    </p>
  );
}
