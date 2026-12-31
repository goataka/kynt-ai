import type { Employee } from "../domain/employee";
import {
  RequestStatus,
  requestStatusLabels,
  type AttendanceRequest,
} from "../domain/request";
import { leaveTextOn } from "../usecases/leave-text";
import { returnedRequestsToFix } from "../usecases/returned-requests";
import { withdrawRequest } from "../usecases/requests";
import { ConfirmBox } from "./ConfirmBox";
import { DayLabel } from "./DayLabel";
import { ownRequestsOf } from "./own-requests";
import { ignoreRepeatedPress } from "./press-guard";
import {
  reasonText,
  requestDetails,
  requestKindText,
  requestSummary,
} from "./request-summary";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 済んだことの文を出す */
  onDone: (message: string | undefined) => void;
  /** 差し戻された申請の中身を、上の欄に入れる */
  onResubmit: (request: AttendanceRequest) => void;
  /** 取り消しの確かめを開いている申請。欄は1つだけ開く（D-091、AC-K106） */
  withdrawing: string | undefined;
  onWithdrawing: (requestId: string | undefined) => void;
}>;

const statusClassNames: Readonly<Record<RequestStatus, string>> = {
  pending: "day-mark",
  approved: "day-mark day-mark-done",
  returned: "day-mark day-mark-attention",
  withdrawn: "day-mark",
};

/** 出し直すのをやめた時に、押したボタンへキーボードの位置を戻すための番号 */
export const resubmitButtonId = (requestId: string) => `resubmit-${requestId}`;

/** 自分の申請。1件を1行にし、直して出し直す申請だけに色を付ける（AC-D38） */
export function OwnRequests({
  state,
  user,
  onError,
  onDone,
  onResubmit,
  withdrawing,
  onWithdrawing,
}: Props) {
  const { dependencies } = state;
  const { leaveTypes } = dependencies.repositories.settings.get();
  const employees = dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  const mine = dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === user.id);
  const { shown, older } = ownRequestsOf(mine, dependencies.now());
  const toFix = new Set(
    returnedRequestsToFix(dependencies, user.id).map(({ id }) => id),
  );
  const leaveTextOf: Parameters<typeof requestSummary>[3] = (request, leave) =>
    leaveTextOn(dependencies, request.applicantId, request.targetDate, leave);

  // 続けて押すと、上へ詰まった次の申請も取り消されるので、確かめてから行う（D-091、AC-K106）
  const withdraw = (requestId: string) => {
    onWithdrawing(undefined);
    const error = state.run(() =>
      withdrawRequest(dependencies, requestId, user.id),
    );
    onError(error);
    onDone(error === undefined ? "申請を取り消しました。" : undefined);
  };

  const rowOf = (r: AttendanceRequest) => {
    const summary = requestSummary(r, leaveTypes, mine, leaveTextOf);
    const details = requestDetails(r, leaveTypes, mine, leaveTextOf);
    const isAsking = withdrawing === r.id;
    const isToFix = toFix.has(r.id);
    const decider = r.deciderId === undefined ? "" : nameOf(r.deciderId);
    const notes = [
      r.status === RequestStatus.pending &&
        r.firstDeciderId !== undefined &&
        "1段目は承認済み",
      r.deciderOnBehalfOf !== undefined &&
        r.deciderId !== undefined &&
        `${decider}さんが、${nameOf(r.deciderOnBehalfOf)}さんの代理で${r.status === RequestStatus.returned ? "差し戻し" : "承認"}`,
      r.proxyId !== undefined && `${nameOf(r.proxyId)}さんが代わりに申請`,
    ].filter((note) => note !== false);
    return (
      <li key={r.id} data-to-fix={isToFix || undefined}>
        {/* 読み上げでは、列に分けず、1つの文で伝える */}
        <span className="sr-only" id={`own-request-${r.id}`}>
          {summary}：{requestStatusLabels[r.status]}
        </span>
        <span className="own-request-status" aria-hidden="true">
          <span
            className={
              r.status === RequestStatus.returned && !isToFix
                ? "day-mark"
                : statusClassNames[r.status]
            }
          >
            {requestStatusLabels[r.status]}
          </span>
        </span>
        <span className="own-request-kind" aria-hidden="true">
          {requestKindText(r)}
        </span>
        <span className="own-request-date" aria-hidden="true">
          <DayLabel date={r.targetDate} />
        </span>
        <div className="own-request-detail">
          {details.length > 0 && (
            <span aria-hidden="true">
              {details
                .map((text) => text.replace(/^（(.*)）$/, "$1"))
                .join("、")}
            </span>
          )}
          {r.decisionComment && (
            <span>
              {decider}さんから：{r.decisionComment}
            </span>
          )}
          <span className="hint">{[reasonText(r), ...notes].join("。")}</span>
        </div>
        {/* 確かめている間も場所を残し、ほかの列と下の行を動かさない（D-091） */}
        {(r.status === RequestStatus.pending || isToFix) && (
          <div
            className="buttons own-request-action"
            style={isAsking ? { visibility: "hidden" } : undefined}
          >
            {r.status === RequestStatus.pending && (
              <button
                type="button"
                aria-describedby={`own-request-${r.id}`}
                onClick={() => onWithdrawing(r.id)}
              >
                取り消す
              </button>
            )}
            {isToFix && (
              <button
                type="button"
                id={resubmitButtonId(r.id)}
                aria-describedby={`own-request-${r.id}`}
                onClick={(event) => {
                  // 欄へ送ると、押した所に「申請する」が来ることがある。続けて押しても出さない
                  ignoreRepeatedPress(event.nativeEvent);
                  onResubmit(r);
                }}
              >
                直して出し直す
              </button>
            )}
          </div>
        )}
        {isAsking && (
          <div className="own-request-confirm">
            <ConfirmBox
              confirmLabel="取り消しを確定する"
              onConfirm={() => withdraw(r.id)}
              onCancel={() => onWithdrawing(undefined)}
            >
              <p>
                {summary}
                の申請を取り消します。取り消した申請は戻せません。要る時は、申請し直します。
              </p>
            </ConfirmBox>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="own-requests">
      <h3>自分の申請</h3>
      <ul aria-label="自分の申請" className="own-request-rows">
        {shown.length > 0 && (
          <li className="own-request-head" aria-hidden="true">
            {["状態", "種類", "対象の日", "内容"].map((label) => (
              <span key={label}>{label}</span>
            ))}
          </li>
        )}
        {shown.length === 0 && (
          <li className="own-request-empty">まだ申請がありません。</li>
        )}
        {shown.map(rowOf)}
      </ul>
      {older.length > 0 && (
        <details className="history">
          <summary>前の申請（{older.length}件）</summary>
          <ul aria-label="前の申請" className="own-request-rows">
            {older.map(rowOf)}
          </ul>
        </details>
      )}
    </div>
  );
}
