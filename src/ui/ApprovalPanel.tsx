import { leaveTextOn } from "../usecases/leave-text";
import { useEffect, useRef, useState } from "react";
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
import { ConfirmBox } from "./ConfirmBox";
import { useFieldErrors } from "./field-error";
import { formatMinutes } from "./format";
import { PersonTimesheet } from "./PersonTimesheet";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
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

type CloseDecision = typeof CloseAction.approve | typeof CloseAction.sendBack;

/**
 * 開いている確かめの欄。いつも画面に1つだけにする（不具合 D-091、AC-K104）
 * 2つ開くと、片方を閉じて下が動いた時に、続けて押した所へ、もう片方の「確定する」が来ることがある
 */
type Confirm =
  | Readonly<{ kind: "bulk" }>
  | Readonly<{ kind: "request"; id: string; decision: Decision }>
  | Readonly<{
      kind: "close";
      id: string;
      action: CloseDecision;
      warnings: readonly string[];
    }>
  // 開いた時に並べた月だけを承認する。開いた後に増えた月は、見ていないので入れない（AC-G28）
  | Readonly<{ kind: "quietCloses"; ids: readonly string[] }>;

/** 1件の申請を判断した後に、カードのあった所に出す文と、その後ろに並んでいた申請 */
type Decided = Readonly<{ text: string; nextIds: readonly string[] }>;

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
  // 承認は確かめてから行う。押し間違いで承認しないため。開くと、前に開いた欄は畳まれる
  const [confirm, setConfirm] = useState<Confirm>();
  /** 判断した時、やめた時、選びや絞りを変えた時に畳む。続けて押しても、確かめを飛ばして判断することが無い */
  const fold = () => setConfirm(undefined);
  const closes = closesAwaitingApproval(state.dependencies, user);
  // 差し戻す時に本人に伝えること（新-89、AC-G26）と、要確認の日を残したまま承認する理由（新-46、AC-G19）
  // 欄を畳んでも、同じ欄を開き直せば残っている。「やめる」と、判断が済んだ時に消す
  const [closeTexts, setCloseTexts] = useState<
    Readonly<Record<string, string>>
  >({});
  const setCloseText = (id: string, action: CloseDecision, text: string) =>
    setCloseTexts((texts) => ({ ...texts, [`${id} ${action}`]: text }));
  // 月の確定で済んだことの文は、残りのカードのすぐ上に出す。画面の外なら、そこまで動かす。AC-G26
  const [closeStatus, setCloseStatus] = useStatusMessage();
  const closeHeadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (closeStatus)
      closeHeadRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [closeStatus]);
  const decideClose = (
    { id, employeeId, month }: (typeof closes)[number],
    action: CloseDecision,
    warningsAccepted = false,
    reason = "",
  ) => {
    const error = state.run(
      () =>
        changeCloseStage(state.dependencies, user, {
          action,
          employeeId,
          month,
          warningsAccepted,
          reason,
        }),
      record(id),
    );
    onError(error);
    if (error === undefined) {
      fold();
      setCloseText(id, CloseAction.approve, "");
      setCloseText(id, CloseAction.sendBack, "");
    }
    // カードが一覧から消えるので、何が起きたかを文で残す
    setCloseStatus(
      error === undefined
        ? action === CloseAction.sendBack
          ? `${nameOf(employeeId)}さんの${month}分の確定を差し戻しました。本人が直して、もう一度確定します。`
          : `${nameOf(employeeId)}さんの${month}分の確定を承認しました。`
        : undefined,
    );
  };
  // 知らせの無い月は、合計を並べて確かめ、まとめて承認できる（新-94、AC-G28）
  const closesWithoutWarning = closes.filter(
    ({ employeeId, month }) =>
      closeWarningsOf(
        state.dependencies,
        employeeId,
        month,
        CloseAction.approve,
      ).length === 0,
  );
  // 差し戻しの文を書きかけた月は、差し戻すつもりだったと見て入れない（新-97、AC-G30）
  const hasDraft = ({ id }: (typeof closes)[number]) =>
    (closeTexts[`${id} ${CloseAction.sendBack}`] ?? "").trim() !== "";
  // 書いている間は、件数と上の文を変えない。変えると、書いている欄が動く。まとめての欄を開く時に外す
  const isLeftOut = (c: (typeof closes)[number]) =>
    hasDraft(c) && !(confirm?.kind === "close" && confirm.id === c.id);
  const quietCloses = closesWithoutWarning.filter((c) => !isLeftOut(c));
  const shownCloses =
    confirm?.kind === "quietCloses"
      ? quietCloses.filter(({ id }) => confirm.ids.includes(id))
      : [];
  const leftOut = closesWithoutWarning.filter(isLeftOut).length;
  const approveShownCloses = () => {
    const failed = shownCloses.flatMap(({ id, employeeId, month }) => {
      const message = state.run(() =>
        changeCloseStage(state.dependencies, user, {
          action: CloseAction.approve,
          employeeId,
          month,
          warningsAccepted: false,
          reason: "",
        }),
      );
      if (message !== undefined)
        return [`${nameOf(employeeId)}さんの${month}分（${message}）`];
      setCloseText(id, CloseAction.approve, "");
      setCloseText(id, CloseAction.sendBack, "");
      return [];
    });
    onError(undefined);
    fold();
    setCloseStatus(
      `${shownCloses.length - failed.length}件の月の確定を承認しました。${failed.length > 0 ? `承認できなかった月：${failed.join("、")}` : ""}`,
    );
  };
  // 1件の申請で済んだことの文は、そのカードのあった所に出す。下の方の申請でも、済んだことが画面の中に見える（新-92、AC-D35）
  const [decided, setDecided] = useState<Decided>();
  const decidedRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // 上のカードが消えた分だけ画面の外に出た時は、見える所まで送る
    if (decided) decidedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [decided]);
  const decide = (requestId: string, decision: Decision) => {
    fold();
    const request = pending.find(({ id }) => id === requestId);
    const place = shown.findIndex(({ id }) => id === requestId);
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
    const done =
      decision === "approved"
        ? outcome.result === DecideResult.firstApproved
          ? "1段目を承認しました。2段目の承認者が承認すると決まります。"
          : "承認しました。"
        : "差し戻しました。";
    setStatus(error === undefined ? done : undefined);
    setDecided(
      error === undefined && request
        ? {
            text: `${nameOf(request.applicantId)}：${summaryOf(request)}。${done}`,
            nextIds: shown.slice(place + 1).map(({ id }) => id),
          }
        : undefined,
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

  // 済んだことの文は、判断した申請の後ろに並んでいた申請の前に置く。後ろに残っていなければ、終わりに置く
  const nextAt = shown.findIndex(({ id }) => decided?.nextIds.includes(id));
  const decidedAt = nextAt === -1 ? shown.length : nextAt;
  // 済んだことは、一覧の上の知らせの欄で読み上げるので、こちらは読み上げない
  const decidedCard = decided && (
    <li
      key="decided"
      ref={decidedRef}
      className="decided-place"
      aria-hidden="true"
    >
      {decided.text}
    </li>
  );

  // undefined は、済んだことの文の場所
  const entries = decided
    ? [...shown.slice(0, decidedAt), undefined, ...shown.slice(decidedAt)]
    : shown;

  // まとめて承認に選んだ申請。承認待ちに残っているものだけを数える。要件 D-10、受け入れ基準 AC-D13
  const [selected, setSelected] = useState<readonly string[]>([]);
  // 表示している申請だけを数える。絞って出していない申請は、選んでいても承認しない（#508 のレビュー、中身を見ずに通さない）
  const chosen = selected.filter((id) => shown.some((r) => r.id === id));
  const reopenCount = pending.filter(
    (r) => chosen.includes(r.id) && reopenTextOf(r) !== undefined,
  ).length;
  // 絞りを変えた時は、出さなくなった申請を選びから外す（#508 のレビュー）
  const changeFilter = (kind: string, applicant: string) => {
    // 開いたままにすると、絞りを戻した時に、確かめのボタンへキーボードの位置が飛ぶ（AC-K104）
    fold();
    // 上の知らせの欄の文も消す。残すと、隠していた文が目に見える所に出て、触っている欄が下へずれる
    setDecided(undefined);
    setStatus(undefined);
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
    fold();
    setSelected(
      checked
        ? [...new Set([...chosen, ...shownIds])]
        : chosen.filter((id) => !shownIds.includes(id)),
    );
  };
  const toggle = (requestId: string, checked: boolean) => {
    fold();
    setSelected(
      checked
        ? [...chosen, requestId]
        : chosen.filter((id) => id !== requestId),
    );
  };
  const approveChosen = () => {
    fold();
    setDecided(undefined);
    let result = { count: 0, firstApproved: 0 };
    const error = state.run(() => {
      result = approveRequests(state.dependencies, user.id, chosen);
    });
    onError(error);
    if (error === undefined) setSelected([]);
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

  return (
    <section aria-labelledby="approval-heading">
      <h2 id="approval-heading">承認</h2>
      {/* カードのあった所に文を出した時は、目に見える文を2か所に出さない */}
      <div className={decided ? "sr-only" : undefined}>
        <StatusMessage shown={status} />
      </div>
      {pending.length === 0 && <p>承認待ちの申請はありません。</p>}
      {pending.length > 1 && (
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
      {pending.length > 1 && (
        <div className="bulk-approval">
          <p className="hint">
            「まとめて承認に選ぶ」で選んだ申請を、一度に承認できます。1件でも承認できない申請があれば、どれも承認しません。差し戻しは理由が要るので、1件ずつ行います。
          </p>
          {confirm?.kind === "bulk" ? (
            <ConfirmBox
              confirmLabel="まとめての承認を確定"
              onConfirm={approveChosen}
              onCancel={fold}
            >
              <p>
                選んだ{chosen.length}
                件を承認します。承認すると、それぞれの本人の勤務表に反映されます。
                {reopenCount > 0 &&
                  `うち${reopenCount}件は、確定か承認をした月が未確定に戻ります。`}
              </p>
            </ConfirmBox>
          ) : (
            <button
              type="button"
              disabled={chosen.length === 0}
              onClick={() => setConfirm({ kind: "bulk" })}
            >
              選んだ{chosen.length}件をまとめて承認
            </button>
          )}
        </div>
      )}
      <ul aria-label="承認待ちの申請" className="request-cards">
        {entries.map((r) => {
          if (r === undefined) return decidedCard;
          const asking =
            confirm?.kind === "request" && confirm.id === r.id
              ? confirm.decision
              : undefined;
          return (
            <li key={r.id}>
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
              {pending.length > 1 && (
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
              {asking === "approved" && (
                <ConfirmBox
                  confirmLabel="承認を確定する"
                  onConfirm={() => decide(r.id, "approved")}
                  onCancel={fold}
                >
                  <p>
                    {nameOf(r.applicantId)}さんの{summaryOf(r)}
                    を承認します。承認すると本人の勤務表に反映されます。
                    {reopenTextOf(r)}
                  </p>
                </ConfirmBox>
              )}
              {asking === "returned" && (
                <ConfirmBox
                  confirmLabel="差し戻しを確定する"
                  onConfirm={() => decide(r.id, "returned")}
                  onCancel={fold}
                >
                  <p>
                    {nameOf(r.applicantId)}さんの{summaryOf(r)}
                    を差し戻します。コメントは本人に見えます。
                  </p>
                </ConfirmBox>
              )}
              {asking === undefined && (
                <div className="buttons">
                  {/* 申請ごとに並ぶので、主のボタンの見た目にしない（使いやすさの採点 X-16） */}
                  <button
                    type="button"
                    aria-describedby={`request-${r.id}`}
                    onClick={() =>
                      setConfirm({
                        kind: "request",
                        id: r.id,
                        decision: "approved",
                      })
                    }
                  >
                    承認する
                  </button>
                  <button
                    type="button"
                    aria-describedby={`request-${r.id}`}
                    // コメントが無い時は、確かめの前に、書く欄を知らせる
                    onClick={() =>
                      (comments[r.id] ?? "").trim() === ""
                        ? decide(r.id, "returned")
                        : setConfirm({
                            kind: "request",
                            id: r.id,
                            decision: "returned",
                          })
                    }
                  >
                    差し戻す
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div ref={closeHeadRef}>
        <h3>月の確定</h3>
        <StatusMessage shown={closeStatus} />
      </div>
      {closes.length === 0 && <p>承認待ちの月の確定はありません。</p>}
      {(quietCloses.length > 1 || shownCloses.length > 0) && (
        <div className="bulk-approval">
          <p className="hint">
            {`期間が終わり、要確認の日が無い月が${closesWithoutWarning.length}件あります。合計を並べて確かめ、まとめて承認できます。`}
            {leftOut > 0 && `差し戻しの途中の${leftOut}件は入れていません。`}
            {closes.length > closesWithoutWarning.length &&
              `知らせのある${closes.length - closesWithoutWarning.length}件は、下で1件ずつ確かめます。`}
          </p>
          {shownCloses.length > 0 ? (
            <ConfirmBox
              readFirst="まとめて承認する月"
              confirmLabel={`${shownCloses.length}件の月の承認を確定する`}
              onConfirm={approveShownCloses}
              onCancel={fold}
            >
              <p>次の月を承認します。どれも要確認の日はありません。</p>
              <ul>
                {shownCloses.map(({ id, employeeId, month }) => (
                  <li key={id}>
                    {nameOf(employeeId)}：{month}分：
                    {closeTotalsText(employeeId, month)}
                  </li>
                ))}
              </ul>
            </ConfirmBox>
          ) : (
            <button
              type="button"
              onClick={() =>
                setConfirm({
                  kind: "quietCloses",
                  ids: quietCloses
                    .filter((c) => !hasDraft(c))
                    .map(({ id }) => id),
                })
              }
            >
              知らせの無い{quietCloses.length}件の合計を見てまとめて承認
            </button>
          )}
        </div>
      )}
      <ul aria-label="承認待ちの月の確定" className="request-cards">
        {closes.map((c) => {
          const panel =
            confirm?.kind === "close" && confirm.id === c.id
              ? confirm
              : undefined;
          const asking = panel?.action === CloseAction.approve;
          const textFor = (action: CloseDecision) => ({
            value: closeTexts[`${c.id} ${action}`] ?? "",
            onChange: (text: string) => setCloseText(c.id, action, text),
            errorPropsOf: (hint: string | undefined) =>
              fieldProps("reason", { scope: c.id, ...(hint && { hint }) }),
          });
          const cancel = (action: CloseDecision) => () => {
            fold();
            setCloseText(c.id, action, "");
          };
          return (
            <li key={c.id}>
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
                <button
                  type="button"
                  onClick={() =>
                    setConfirm({
                      kind: "close",
                      id: c.id,
                      action: CloseAction.approve,
                      warnings: closeWarningsOf(
                        state.dependencies,
                        c.employeeId,
                        c.month,
                        CloseAction.approve,
                      ),
                    })
                  }
                >
                  月の確定を承認する
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirm({
                      kind: "close",
                      id: c.id,
                      action: CloseAction.sendBack,
                      warnings: [],
                    })
                  }
                >
                  月の確定を差し戻す
                </button>
              </div>
              {panel?.action === CloseAction.sendBack && (
                <CloseWarningConfirm
                  notice={`${nameOf(c.employeeId)}さんの${c.month}分を未確定に戻します。本人が直して、もう一度確定します。伝えることは、この人の勤務表を見られる人（人事・労務など）にも出ます。`}
                  warnings={[]}
                  proceedLabel="差し戻しを確定する"
                  onProceed={() =>
                    decideClose(
                      c,
                      CloseAction.sendBack,
                      false,
                      textFor(CloseAction.sendBack).value,
                    )
                  }
                  onCancel={cancel(CloseAction.sendBack)}
                  reason={{
                    label: "本人に伝えること（任意）",
                    ...textFor(CloseAction.sendBack),
                  }}
                />
              )}
              {/* 知らせが無い時は、誤りと同じ赤い囲みにしない。確かめるまでの間に知らせが出る日が増えたら、書き込みの側で止まる */}
              {asking && panel.warnings.length === 0 && (
                <ConfirmBox
                  confirmLabel="月の承認を確定する"
                  onConfirm={() => decideClose(c, CloseAction.approve)}
                  onCancel={cancel(CloseAction.approve)}
                >
                  <p>
                    {nameOf(c.employeeId)}さんの{c.month}分を承認します。
                  </p>
                </ConfirmBox>
              )}
              {asking && panel.warnings.length > 0 && (
                <CloseWarningConfirm
                  warnings={panel.warnings}
                  proceedLabel="このまま承認する"
                  onProceed={() =>
                    decideClose(
                      c,
                      CloseAction.approve,
                      true,
                      textFor(CloseAction.approve).value,
                    )
                  }
                  onCancel={cancel(CloseAction.approve)}
                  reason={
                    attentionDaysToPass(state.dependencies, {
                      action: CloseAction.approve,
                      employeeId: c.employeeId,
                      month: c.month,
                    }) > 0
                      ? textFor(CloseAction.approve)
                      : undefined
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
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
