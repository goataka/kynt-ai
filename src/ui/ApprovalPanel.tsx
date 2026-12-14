import { useState } from "react";
import { formatMinutes } from "./format";
import { canDecide } from "../domain/approval";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { punchKindLabels } from "../domain/punch";
import { requestKindLabels, type AttendanceRequest } from "../domain/request";
import { CloseAction } from "../domain/monthly-close";
import {
  changeCloseStage,
  closesAwaitingApproval,
} from "../usecases/monthly-close";
import { decideRequest, type Decision } from "../usecases/requests";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";
import { StatusMessage, useStatusMessage } from "./StatusMessage";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** その人が承認できる、承認待ちの申請 */
export function pendingApprovals(state: AppState, user: Employee) {
  const { employees, requests } = state.dependencies.repositories;
  const everyone = employees.list();
  const today = toBusinessDate(state.dependencies.now());
  return requests
    .list()
    .filter(
      (r) => r.status === "pending" && canDecide(r, user.id, everyone, today),
    );
}

function describe(request: AttendanceRequest) {
  const corrected = request.correctedPunch;
  const correction = corrected
    ? ` ${punchKindLabels[corrected.kind]} ${toBusinessTime(corrected.punchedAt)}`
    : "";
  const planned =
    request.plannedMinutes === undefined
      ? ""
      : ` 予定 ${formatMinutes(request.plannedMinutes)}`;
  const swap = request.swapDate ? ` ${request.swapDate}と入れ替え` : "";
  return `${request.targetDate} ${requestKindLabels[request.kind]}${correction}${planned}${swap}`;
}

export function ApprovalPanel({ state, user, onError }: Props) {
  const [comments, setComments] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const [status, setStatus] = useStatusMessage();
  const { record, fieldProps } = useFieldErrors();
  const employees = state.dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  const pending = pendingApprovals(state, user);
  const closes = closesAwaitingApproval(state.dependencies, user);
  const decideClose = (
    employeeId: string,
    month: string,
    action: typeof CloseAction.approve | typeof CloseAction.sendBack,
  ) =>
    onError(
      state.run(() =>
        changeCloseStage(state.dependencies, user, {
          action,
          employeeId,
          month,
        }),
      ),
    );

  const decide = (requestId: string, decision: Decision) => {
    const error = state.run(
      () =>
        decideRequest(state.dependencies, {
          requestId,
          deciderId: user.id,
          decision,
          comment: comments[requestId] ?? "",
        }),
      record(requestId),
    );
    onError(error);
    setStatus(
      error === undefined
        ? decision === "approved"
          ? "承認しました。"
          : "差し戻しました。"
        : undefined,
    );
  };

  return (
    <section aria-labelledby="approval-heading">
      <h2 id="approval-heading">承認</h2>
      <StatusMessage shown={status} />
      {pending.length === 0 && <p>承認待ちの申請はありません。</p>}
      <ul aria-label="承認待ちの申請">
        {pending.map((r) => (
          <li key={r.id}>
            <p id={`request-${r.id}`}>
              {nameOf(r.applicantId)}：{describe(r)}
              {r.reason && `（理由：${r.reason}）`}
            </p>
            <label>
              コメント（差し戻す時は必須）
              <input
                value={comments[r.id] ?? ""}
                onChange={(e) =>
                  setComments({ ...comments, [r.id]: e.target.value })
                }
                {...fieldProps("comment", { scope: r.id })}
              />
            </label>
            <button
              type="button"
              aria-describedby={`request-${r.id}`}
              onClick={() => decide(r.id, "approved")}
            >
              承認する
            </button>
            <button
              type="button"
              aria-describedby={`request-${r.id}`}
              onClick={() => decide(r.id, "returned")}
            >
              差し戻す
            </button>
          </li>
        ))}
      </ul>
      <h3>月の確定</h3>
      {closes.length === 0 && <p>承認待ちの月の確定はありません。</p>}
      <ul aria-label="承認待ちの月の確定">
        {closes.map((c) => (
          <li key={c.id}>
            <p>
              {nameOf(c.employeeId)}：{c.month}分の勤務表を確定しました
            </p>
            <button
              type="button"
              onClick={() =>
                decideClose(c.employeeId, c.month, CloseAction.approve)
              }
            >
              月の確定を承認する
            </button>
            <button
              type="button"
              onClick={() =>
                decideClose(c.employeeId, c.month, CloseAction.sendBack)
              }
            >
              月の確定を差し戻す
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
