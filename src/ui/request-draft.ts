import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import {
  annualLeaveTypeId,
  LeaveUnit,
  type LeaveDetail,
} from "../domain/leave";
import { PunchKind, WorkLocation } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";
import type { Dependencies } from "../usecases/dependencies";
import { correctionDayOf } from "../usecases/requests";

export type CorrectionForm = Readonly<{
  kind: PunchKind;
  time: string;
  /** 次の日の打刻。0時を越えた退勤など、勤務の日の次の日の打刻を直す時（新-54）。選ぶまでは、時刻と打刻から見立てる（新-80） */
  nextDay: boolean | undefined;
  location: WorkLocation;
  replacesPunchId: string;
}>;

/** 申請の欄の、始めの中身。種類、日、理由は申請にそのままあるので入れない */
export type RequestDraft = Readonly<{
  correction: CorrectionForm;
  breakEndTime: string;
  leave: LeaveDetail;
  plannedHours: string;
  plannedRestMinutes: string;
  swapDate: string;
  sourceRequestId: string;
}>;

export const emptyDraft: RequestDraft = {
  correction: {
    kind: PunchKind.clockIn,
    time: "",
    nextDay: undefined,
    location: WorkLocation.office,
    replacesPunchId: "",
  },
  breakEndTime: "",
  leave: { typeId: annualLeaveTypeId, unit: LeaveUnit.full },
  plannedHours: "1",
  plannedRestMinutes: "0",
  swapDate: "",
  sourceRequestId: "",
};

function correctionOf(
  dependencies: Dependencies,
  { applicantId, targetDate, correctedPunch }: AttendanceRequest,
): CorrectionForm {
  if (!correctedPunch) return emptyDraft.correction;
  const { kind, location, punchedAt, replacesPunchId } = correctedPunch;
  const time = toBusinessTime(punchedAt);
  const nextDay = toBusinessDate(punchedAt) > targetDate;
  const guessed = correctionDayOf(dependencies, applicantId, targetDate, {
    kind,
    location,
    replacesPunchId,
    time,
  });
  return {
    kind,
    time,
    // 見立てと同じなら選んだことにしない。時刻を直した時に、もう一度見立てる
    nextDay: guessed.nextDay === nextDay ? undefined : nextDay,
    location,
    replacesPunchId: replacesPunchId ?? "",
  };
}

/** 前に出した申請の中身を、もう一度出すための欄の形にする（AC-D38） */
export function requestDraftOf(
  dependencies: Dependencies,
  request: AttendanceRequest,
): RequestDraft {
  const { breakEndPunch, leave, plannedMinutes } = request;
  const { leaveTypes } = dependencies.repositories.settings.get();
  return {
    correction: correctionOf(dependencies, request),
    breakEndTime: breakEndPunch ? toBusinessTime(breakEndPunch.punchedAt) : "",
    // 会社が外した休暇の種類は選べないので、初めの種類に戻す
    leave:
      leave && leaveTypes.some(({ id }) => id === leave.typeId)
        ? {
            typeId: leave.typeId,
            unit: leave.unit,
            ...(leave.hours === undefined ? {} : { hours: leave.hours }),
          }
        : emptyDraft.leave,
    ...(plannedMinutes === undefined
      ? {
          plannedHours: emptyDraft.plannedHours,
          plannedRestMinutes: emptyDraft.plannedRestMinutes,
        }
      : {
          plannedHours: String(Math.floor(plannedMinutes / 60)),
          plannedRestMinutes: String(plannedMinutes % 60),
        }),
    swapDate: request.swapDate ?? "",
    sourceRequestId: request.sourceRequestId ?? "",
  };
}
