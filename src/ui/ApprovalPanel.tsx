import { leaveTextOn } from "../usecases/leave-text";
import { useState } from "react";
import { workDateGroupsOf } from "../usecases/work-dates";
import { canDecide } from "../domain/approval";
import { timeOnWorkDate, toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { punchKindLabels } from "../domain/punch";
import { requestKindLabels, requestStatusLabels } from "../domain/request";
import { CloseAction, closeStageLabels } from "../domain/monthly-close";
import { CloseWarningConfirm } from "./CloseWarningConfirm";
import {
  changeCloseStage,
  attentionDaysToPass,
  closeWarningsOf,
  closesAwaitingApproval,
} from "../usecases/monthly-close";
import { effectivePunchesOf } from "../usecases/attendance";
import { attentionSummaryOf, closeTotalsOf } from "../usecases/timesheet";
import {
  approveRequests,
  DecideResult,
  decideRequest,
  isFirstOfTwoSteps,
  monthsReopenedByApproval,
  type Decision,
} from "../usecases/requests";
import type { AppState } from "./useAppState";
import { useFieldErrors } from "./field-error";
import { formatMinutes } from "./format";
import { PersonTimesheet } from "./PersonTimesheet";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { useKeptPlaces } from "./useKeptPlaces";
import { dateTimeText, reasonText, requestSummary } from "./request-summary";

/** 判断した申請を一度に出す件数。さらに見るごとにこの件数ずつ足す。D-027 */
const historyLimit = 20;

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

/** 確かめの欄を開いた時に、キーボードの位置を確かめのボタンへ移す。描くたびに替わらない関数にし、開いた時の1回だけにする */
const focusOnOpen = (button: HTMLButtonElement | null) => button?.focus();

export function ApprovalPanel({ state, user, onError }: Props) {
  const [comments, setComments] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const [status, setStatus] = useStatusMessage();
  const [historyShown, setHistoryShown] = useState(historyLimit);
  const { record, fieldProps } = useFieldErrors();
  const employees = state.dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  const pending = pendingApprovals(state, user);
  // 月の確定の承認の前に、要確認の日の数と中身を出す。勤務表へ行かずに当たりを付けられる（PURE の P-8、AC-G21）
  // 中身を見る時は「勤務表を見る」で、その人のその月を開く（AC-K91）
  const attentionSummaryText = (employeeId: string, month: string) => {
    const employee = employees.find((e) => e.id === employeeId);
    if (!employee) return "";
    const { days, labels } = attentionSummaryOf(
      state.dependencies,
      employee,
      month,
    );
    return days === 0
      ? "要確認の日はありません。"
      : `要確認の日が${days}日あります（${labels
          .map(([label, count]) => `${label}${count}日`)
          .join("、")}）。`;
  };
  // 何を確かめて承認するかが分かるよう、その月の時間の合計も出す（新-79、AC-G25）
  const closeTotalsText = (employeeId: string, month: string) => {
    const employee = employees.find((e) => e.id === employeeId);
    if (!employee) return "";
    return closeTotalsOf(state.dependencies, employee, month)
      .map(([label, minutes]) => `${label} ${formatMinutes(minutes)}`)
      .join("、");
  };
  /**
   * 打刻修正の判断の材料に、その日の今の打刻（同じ種類）を出す。直す前と後を比べて承認できるようにする
   * 使いやすさの採点 X-06、AC-K49
   */
  const currentPunchText = (r: (typeof pending)[number]) => {
    const corrected = r.correctedPunch;
    if (!corrected) return undefined;
    // 勤務の日（始業した日）の打刻と比べる。0時を越えた退勤は「翌」を付ける（新-54）
    const punches =
      workDateGroupsOf(
        state.dependencies,
        r.applicantId,
        effectivePunchesOf(state.dependencies, r.applicantId),
      ).get(r.targetDate) ?? [];
    // 休憩の始まりと終わりを1つの申請で直す時は、両方の今の打刻を出す（AC-D33）
    return [corrected, r.breakEndPunch]
      .filter((punch) => punch !== undefined)
      .map(({ kind }) => {
        const times = punches
          .filter((p) => p.kind === kind)
          .map((p) => timeOnWorkDate(p.punchedAt, r.targetDate))
          .join("、");
        return `今の${punchKindLabels[kind]}の打刻：${times === "" ? "なし" : times}`;
      })
      .join("　");
  };
  /**
   * 承認すると未確定に戻る月を、承認の前に知らせる。確定や承認をやり直すことを、承認する人が知ってから決められるようにする
   * 機能候補 新-71、受け入れ基準 AC-G20
   */
  const reopenTextOf = (r: (typeof pending)[number]) => {
    const months = monthsReopenedByApproval(state.dependencies, r);
    if (months.length === 0) return undefined;
    const listed = months
      .map(({ month, stage }) => `${month}（${closeStageLabels[stage]}）`)
      .join("、");
    // 2段の承認の1段目では月は戻らず、2段目の承認で戻る
    return isFirstOfTwoSteps(state.dependencies, r, user.id)
      ? `2段目の承認で、${listed}が未確定に戻り、本人の確定と上長の承認をやり直すことになります。`
      : `承認すると、${listed}が未確定に戻り、本人の確定と上長の承認をやり直すことになります。`;
  };
  const allRequests = state.dependencies.repositories.requests.list();
  const { leaveTypes } = state.dependencies.repositories.settings.get();
  const summaryOf = (r: (typeof allRequests)[number]) =>
    requestSummary(r, leaveTypes, allRequests, (request, leave) =>
      leaveTextOn(
        state.dependencies,
        request.applicantId,
        request.targetDate,
        leave,
      ),
    );
  // 自分が判断した申請。承認の後に一覧から消えても、何をいつ判断したかを確かめられるようにする
  const history = allRequests
    .filter(
      (r) =>
        r.deciderId === user.id &&
        r.decidedAt !== undefined &&
        (r.status === "approved" || r.status === "returned"),
    )
    .toSorted((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
  const shownHistory = history.slice(0, historyShown);
  // 承認は確かめてから行う。押し間違いで承認しないため
  // 申請ごとに開き、ほかの申請の確かめは閉じない。閉じると、下のカードが動く（AC-K104）
  const [confirming, setConfirming] = useState<readonly string[]>([]);
  const stopConfirming = (id: string) =>
    setConfirming((ids) => ids.filter((other) => other !== id));

  const closes = closesAwaitingApproval(state.dependencies, user);
  // カードの中に開いている欄。1枚に1つで、warnings があれば承認の前の知らせ（AC-G12）、無ければ差し戻しの確かめ（新-89、AC-G26）
  // text は、要確認の日を残したまま承認する理由（新-46、AC-G19）か、差し戻す時に本人に伝えること
  // ほかのカードの欄は閉じない。閉じると、その分だけ下のカードが動き、書きかけの文も消える（AC-K104）
  const [closePanels, setClosePanels] = useState<
    Readonly<
      Record<
        string,
        Readonly<{ warnings?: readonly string[]; text: string }> | undefined
      >
    >
  >({});
  const setClosePanel = (id: string, panel: (typeof closePanels)[string]) =>
    setClosePanels((panels) => ({ ...panels, [id]: panel }));
  // 済んだことは、そのカードのあった所に出す。場所を詰めないので、次の人のボタンが押した所へ来ない。AC-G26、AC-K104
  const [closeStatus, setCloseStatus] = useStatusMessage();
  const closePlaces = useKeptPlaces(closes.map((c) => c.id));
  const decideClose = (
    { id, employeeId, month }: (typeof closes)[number],
    action: typeof CloseAction.approve | typeof CloseAction.sendBack,
    warningsAccepted = false,
    reason = "",
  ) => {
    const error = state.run(() =>
      changeCloseStage(state.dependencies, user, {
        action,
        employeeId,
        month,
        warningsAccepted,
        reason,
      }),
    );
    onError(error);
    if (error === undefined) setClosePanel(id, undefined);
    if (error !== undefined) return setCloseStatus(undefined);
    const text =
      action === CloseAction.sendBack
        ? `${nameOf(employeeId)}さんの${month}分の確定を差し戻しました。本人が直して、もう一度確定します。`
        : `${nameOf(employeeId)}さんの${month}分の確定を承認しました。`;
    setCloseStatus(text);
    closePlaces.finish(id, text);
  };
  const approveClose = (close: (typeof closes)[number]) => {
    const { id, employeeId, month } = close;
    const warnings = closeWarningsOf(
      state.dependencies,
      employeeId,
      month,
      CloseAction.approve,
    );
    const open = closePanels[id];
    if (warnings.length > 0)
      setClosePanel(id, {
        warnings,
        // もう一度押しても、書いた理由を消さない
        text: open?.warnings === undefined ? "" : open.text,
      });
    else decideClose(close, CloseAction.approve);
  };

  const decide = (requestId: string, decision: Decision) => {
    stopConfirming(requestId); // 保存すると一覧から消えるので、中身を先に取っておく
    const target = shown.find(({ id }) => id === requestId);
    // 1段目の承認で2段目に回ったかを、書き込みの中で受け取る。要件 D-07
    const outcome: { result: DecideResult } = {
      result: DecideResult.decided,
    };
    const error = state.run(() => {
      outcome.result = decideRequest(state.dependencies, {
        requestId,
        deciderId: user.id,
        decision,
        comment: comments[requestId] ?? "",
      });
    }, record(requestId));
    onError(error);
    const text =
      error !== undefined
        ? undefined
        : decision === "approved"
          ? outcome.result === DecideResult.firstApproved
            ? "1段目を承認しました。2段目の承認者が承認すると決まります。"
            : "承認しました。"
          : "差し戻しました。";
    setStatus(text);
    if (text !== undefined && target !== undefined)
      requestPlaces.finish(
        requestId,
        `${nameOf(target.applicantId)}：${summaryOf(target)}。${text}`,
      );
  };

  // 種類と申請した人で絞る。申請が多い時に、同じ種類をまとめて見て選べるようにする（PURE の P-7、AC-D32）
  const [kindFilter, setKindFilter] = useState("");
  const [applicantFilter, setApplicantFilter] = useState("");
  const kindsInPending = [...new Set(pending.map((r) => r.kind))];
  const applicantsInPending = [...new Set(pending.map((r) => r.applicantId))];
  // 承認して残りが減り、選んだ種類や人の申請が無くなった時は、絞りを外して残りを出す
  const kindShown =
    pending.length > 1 && kindsInPending.some((k) => k === kindFilter)
      ? kindFilter
      : "";
  const applicantShown =
    pending.length > 1 && applicantsInPending.includes(applicantFilter)
      ? applicantFilter
      : "";
  const shown = pending.filter(
    (r) =>
      (kindShown === "" || r.kind === kindShown) &&
      (applicantShown === "" || r.applicantId === applicantShown),
  );
  // 1件ずつ判断した時は、済んだことを、そのカードのあった所に出す。場所を詰めない。新-92、AC-D34
  const requestPlaces = useKeptPlaces(shown.map((r) => r.id));
  // 判断して残りが1件になっても、絞りの欄などを消さない。初めから1件の時は、済んでも出さない。どちらも、下のカードを動かさないため
  const several = pending.length > 1 || requestPlaces.places.length > 1;

  // まとめて承認に選んだ申請。承認待ちに残っているものだけを数える。要件 D-10、受け入れ基準 AC-D13
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [bulkConfirming, setBulkConfirming] = useState(false);
  // 表示している申請だけを数える。絞って出していない申請は、選んでいても承認しない（#508 のレビュー、中身を見ずに通さない）
  const chosen = selected.filter((id) => shown.some((r) => r.id === id));
  const reopenCount = pending.filter(
    (r) => chosen.includes(r.id) && reopenTextOf(r) !== undefined,
  ).length;
  // 絞りを変えた時は、出さなくなった申請を選びから外す（#508 のレビュー）
  const changeFilter = (kind: string, applicant: string) => {
    requestPlaces.clear();
    setBulkConfirming(false);
    setKindFilter(kind);
    setApplicantFilter(applicant);
    setSelected((list) =>
      list.filter((id) =>
        pending.some(
          (r) =>
            r.id === id &&
            (kind === "" || r.kind === kind) &&
            (applicant === "" || r.applicantId === applicant),
        ),
      ),
    );
  };
  // 表示している申請をすべて選ぶ。絞り込みで出していない申請は選ばない（AC-D32）
  const shownIds = shown.map((r) => r.id);
  const allShownChosen =
    shownIds.length > 0 && shownIds.every((id) => chosen.includes(id));
  const chooseAllShown = (checked: boolean) => {
    setBulkConfirming(false);
    setSelected(
      checked
        ? [...new Set([...chosen, ...shownIds])]
        : chosen.filter((id) => !shownIds.includes(id)),
    );
  };
  const toggle = (requestId: string, checked: boolean) => {
    setBulkConfirming(false);
    setSelected(
      checked
        ? [...chosen, requestId]
        : chosen.filter((id) => id !== requestId),
    );
  };
  const approveChosen = () => {
    setBulkConfirming(false);
    let result = { count: 0, firstApproved: 0 };
    const error = state.run(() => {
      result = approveRequests(state.dependencies, user.id, chosen);
    });
    onError(error);
    if (error === undefined) {
      setSelected([]);
      requestPlaces.clear();
    }
    setStatus(
      error === undefined
        ? `${result.count}件の申請を承認しました。${
            result.firstApproved > 0
              ? `うち${result.firstApproved}件は1段目の承認で、2段目の承認を待ちます。`
              : ""
          }`
        : undefined,
    );
  };

  const noRequests = "承認待ちの申請はありません。";
  const noCloses = "承認待ちの月の確定はありません。";
  // 読み上げには上の欄で伝えるので、二重に読まない
  const finishedCard = (
    { refOf, latest }: Pick<typeof requestPlaces, "refOf" | "latest">,
    id: string,
    { text, height }: Readonly<{ text: string; height: number }>,
    /** もう残っていない時の文。欄の外に足すと下のカードが動くので、済んだカードの中に出す */
    nothingLeft: string | false,
  ) => (
    <li
      key={id}
      ref={refOf(id)}
      className="finished"
      style={{ minHeight: height }}
      aria-hidden="true"
    >
      <div>
        <p>{text}</p>
        {id === latest && nothingLeft && <p className="hint">{nothingLeft}</p>}
      </div>
    </li>
  );
  return (
    <section aria-labelledby="approval-heading">
      <h2 id="approval-heading">承認</h2>
      <StatusMessage shown={status} readOnlyAloud={requestPlaces.kept} />
      {several && (
        <div className="approval-filters">
          <label>
            申請の種類
            <select
              value={kindShown}
              onChange={(e) => changeFilter(e.target.value, applicantShown)}
            >
              <option value="">すべて</option>
              {kindsInPending.map((kind) => (
                <option key={kind} value={kind}>
                  {requestKindLabels[kind]}
                </option>
              ))}
            </select>
          </label>
          <label>
            申請した人
            <select
              value={applicantShown}
              onChange={(e) => changeFilter(kindShown, e.target.value)}
            >
              <option value="">すべて</option>
              {applicantsInPending.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={allShownChosen}
              onChange={(e) => chooseAllShown(e.target.checked)}
            />
            {`表示中の${shown.length}件をすべて選ぶ`}
          </label>
        </div>
      )}
      {several && (
        <div className="bulk-approval">
          <p className="hint">
            「まとめて承認に選ぶ」で選んだ申請を、一度に承認できます。1件でも承認できない申請があれば、どれも承認しません。差し戻しは理由が要るので、1件ずつ行います。
          </p>
          {bulkConfirming ? (
            <div>
              <p>
                選んだ{chosen.length}
                件を承認します。承認すると、それぞれの本人の勤務表に反映されます。
                {reopenCount > 0 &&
                  `うち${reopenCount}件は、確定か承認をした月が未確定に戻ります。`}
              </p>
              <div className="buttons">
                <button
                  type="button"
                  className="primary"
                  onClick={approveChosen}
                >
                  まとめての承認を確定
                </button>
                <button type="button" onClick={() => setBulkConfirming(false)}>
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={chosen.length === 0}
              onClick={() => setBulkConfirming(true)}
            >
              選んだ{chosen.length}件をまとめて承認
            </button>
          )}
        </div>
      )}
      <ul aria-label="承認待ちの申請" className="request-cards">
        {requestPlaces.places.map(({ id, finished }) => {
          if (finished)
            return finishedCard(
              requestPlaces,
              id,
              finished,
              pending.length === 0 && noRequests,
            );
          const r = shown.find((request) => request.id === id);
          return (
            r && (
              <li key={id} ref={requestPlaces.refOf(id)}>
                <p id={`request-${r.id}`}>
                  {nameOf(r.applicantId)}：{summaryOf(r)}
                </p>
                {currentPunchText(r) && (
                  <p className="hint">{currentPunchText(r)}</p>
                )}
                {reopenTextOf(r) && (
                  <p className="warning" id={`reopen-${r.id}`}>
                    {reopenTextOf(r)}
                  </p>
                )}
                <p className="hint">
                  {reasonText(r)}。申請 {dateTimeText(r.requestedAt)}
                  {r.proxyId !== undefined &&
                    `。${nameOf(r.proxyId)}が代わりに申請`}
                  {r.firstDeciderId !== undefined &&
                    `。1段目は${nameOf(r.firstDeciderId)}が承認済みで、2段目の承認を待っています`}
                </p>
                {several && (
                  <label>
                    <input
                      type="checkbox"
                      aria-describedby={`request-${r.id}`}
                      checked={chosen.includes(r.id)}
                      onChange={(e) => toggle(r.id, e.target.checked)}
                    />
                    まとめて承認に選ぶ
                  </label>
                )}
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
                {confirming.includes(r.id) ? (
                  <div>
                    <p>
                      {nameOf(r.applicantId)}さんの{summaryOf(r)}
                      を承認します。承認すると本人の勤務表に反映されます。
                      {reopenTextOf(r)}
                    </p>
                    <div className="buttons">
                      <button
                        type="button"
                        className="primary"
                        ref={focusOnOpen}
                        aria-describedby={`request-${r.id}`}
                        onClick={() => decide(r.id, "approved")}
                      >
                        承認を確定する
                      </button>
                      <button
                        type="button"
                        onClick={() => stopConfirming(r.id)}
                      >
                        やめる
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="buttons">
                    {/* 申請ごとに並ぶので、主のボタンの見た目にしない（使いやすさの採点 X-16） */}
                    <button
                      type="button"
                      aria-describedby={`request-${r.id}`}
                      onClick={() => setConfirming((ids) => [...ids, r.id])}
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
                  </div>
                )}
              </li>
            )
          );
        })}
      </ul>
      {pending.length === 0 && !requestPlaces.kept && <p>{noRequests}</p>}
      <h3>月の確定</h3>
      <StatusMessage shown={closeStatus} readOnlyAloud={closePlaces.kept} />
      <ul aria-label="承認待ちの月の確定" className="request-cards">
        {closePlaces.places.map(({ id, finished }) => {
          if (finished)
            return finishedCard(
              closePlaces,
              id,
              finished,
              closes.length === 0 && noCloses,
            );
          const c = closes.find((close) => close.id === id);
          const panel = closePanels[id];
          return (
            c && (
              <li key={id} ref={closePlaces.refOf(id)}>
                <p>
                  {nameOf(c.employeeId)}：{c.month}分の勤務表を確定しました
                </p>
                <p>{closeTotalsText(c.employeeId, c.month)}</p>
                <p className="hint">
                  {attentionSummaryText(c.employeeId, c.month)}{" "}
                  <PersonTimesheet
                    employeeId={c.employeeId}
                    month={c.month}
                    label={`${nameOf(c.employeeId)}の${c.month}の勤務表を見る`}
                  >
                    勤務表を見る
                  </PersonTimesheet>
                </p>
                {/* 並びの部品に入れ、折り返しても左がそろい、間が空くようにする（AC-K98、D-087） */}
                <div className="buttons">
                  <button type="button" onClick={() => approveClose(c)}>
                    月の確定を承認する
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      // 欄を出した後もこのボタンは残る。もう一度押しても、書いた文を消さない
                      if (panel && !panel.warnings) return;
                      setClosePanel(c.id, { text: "" });
                    }}
                  >
                    月の確定を差し戻す
                  </button>
                </div>
                {panel && !panel.warnings && (
                  <CloseWarningConfirm
                    notice={`${nameOf(c.employeeId)}さんの${c.month}分を未確定に戻します。本人が直して、もう一度確定します。伝えることは、この人の勤務表を見られる人（人事・労務など）にも出ます。`}
                    warnings={[]}
                    proceedLabel="差し戻しを確定する"
                    onProceed={() =>
                      decideClose(c, CloseAction.sendBack, false, panel.text)
                    }
                    onCancel={() => setClosePanel(c.id, undefined)}
                    reason={{
                      label: "本人に伝えること（任意）",
                      value: panel.text,
                      onChange: (text) => setClosePanel(c.id, { text }),
                    }}
                  />
                )}
                {panel?.warnings && (
                  <CloseWarningConfirm
                    warnings={panel.warnings}
                    proceedLabel="このまま承認する"
                    onProceed={() =>
                      decideClose(c, CloseAction.approve, true, panel.text)
                    }
                    onCancel={() => setClosePanel(c.id, undefined)}
                    reason={
                      attentionDaysToPass(state.dependencies, {
                        action: CloseAction.approve,
                        employeeId: c.employeeId,
                        month: c.month,
                      }) > 0
                        ? {
                            value: panel.text,
                            onChange: (text) =>
                              setClosePanel(c.id, { ...panel, text }),
                          }
                        : undefined
                    }
                  />
                )}
              </li>
            )
          );
        })}
      </ul>
      {closes.length === 0 && !closePlaces.kept && <p>{noCloses}</p>}
      {/* 判断した申請は振り返る時だけ見るので畳み、承認待ちを先に見せる */}
      <details className="history">
        <summary>あなたが判断した申請（{history.length}件）</summary>
        {history.length === 0 ? (
          <p>まだ判断した申請はありません。</p>
        ) : (
          <ul aria-label="判断した申請">
            {shownHistory.map((r) => (
              <li key={r.id}>
                {nameOf(r.applicantId)}：{summaryOf(r)}：
                {requestStatusLabels[r.status]}（
                {dateTimeText(r.decidedAt ?? r.requestedAt)}）
                {` ${reasonText(r)}`}
                {r.decisionComment && ` コメント：${r.decisionComment}`}
              </li>
            ))}
          </ul>
        )}
        {history.length > shownHistory.length && (
          <button
            type="button"
            onClick={() => setHistoryShown((n) => n + historyLimit)}
          >
            さらに{historyLimit}件を見る
          </button>
        )}
        <p className="hint">新しい順に出します。</p>
      </details>
    </section>
  );
}
