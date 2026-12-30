import {
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { roleLabels, type Role } from "../domain/role";
import type { CollectionStore } from "../data/collection-store";
import { deciderIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { hasRetiredBy, type Employee } from "../domain/employee";
import { timesheetWideRoles, visibleEmployeesOf } from "../domain/visibility";
import {
  autoLogoutMessage,
  logout,
  logoutUnrecordedMessage,
  mustChangePassword,
  recordRememberedLoginResumed,
  rememberedLoginProblemOf,
  type RememberedLogin,
} from "../usecases/auth";
import {
  canApproveAnyClose,
  closesAwaitingApproval,
} from "../usecases/monthly-close";
import { returnedRequestsToFix } from "../usecases/returned-requests";
import { ApprovalPanel, pendingApprovals } from "./ApprovalPanel";
import { AuditPanel } from "./AuditPanel";
import { canSeeAuditLogs } from "../usecases/audit-view";
import { canSeeClosing, ClosingPanel } from "./ClosingPanel";
import { LeavePanel } from "./LeavePanel";
import { canSeeOvertime, OvertimePanel } from "./OvertimePanel";
import { FirstPasswordPanel } from "./FirstPasswordPanel";
import { testPassword } from "../demo/test-data";
import { isDemoData } from "../usecases/data-management";
import { LoginPanel, loginIdFieldId } from "./LoginPanel";
import { bandItemsOf, noticeItemsFor } from "./notice-items";
import { NoticeBand, NoticeButton, NoticePanel } from "./Notices";
import { OutOfScopeList } from "./OutOfScope";
import { buildInfo, versionLabel } from "./version";
import { SiteSwitch } from "./SiteSwitch";
import { Icon } from "./Icon";
import { firstSetupTab, SetupSteps } from "./SetupSteps";
import { StartPanel } from "./StartPanel";
import { TryAsPanel, tryAsFirstButtonId } from "./TryAsPanel";
import { StatusPanel } from "./StatusPanel";
import { canSeeStatusSummary } from "../usecases/status-summary";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { WelcomePanel } from "./WelcomePanel";
import { PasswordPanel } from "./PasswordPanel";
import { createMemorySession, type Session } from "./session";
import type { Dependencies } from "../usecases/dependencies";
import { canSeeCompany, CompanyPanel } from "./CompanyPanel";
import { DataPanel } from "./DataPanel";
import { errorMessageId, ShownErrorContext } from "./field-error";
import { canSeeEmployees, EmployeesPanel } from "./EmployeesPanel";
import { RequestPanel, type RequestPrefill } from "./RequestPanel";
import { canSeeShifts, ShiftPanel, type ShiftDrafts } from "./ShiftPanel";
import { PunchPanel } from "./PunchPanel";
import { TimesheetPanel } from "./TimesheetPanel";
import { OpenTimesheetContext, type PressedName } from "./PersonTimesheet";
import { featureReferenceUrl, manualSectionOfTab } from "./manual-links";
import { Tab, bottomBarTabs, tabGroups, tabLabels } from "./tabs";
import { useAppState } from "./useAppState";
import { canSeeWorkStyles, WorkStylesPanel } from "./WorkStylesPanel";

/** その人がタブを開けるか。機能一覧の「試すなら」の確かめにも使う（D-066） */
export function canOpen(
  tab: Tab,
  user: Employee,
  employees: readonly Employee[],
  today: string,
) {
  if (tab === Tab.approval) {
    return (
      employees.some((e) =>
        deciderIdsFor(e.id, employees, today).includes(user.id),
      ) || canApproveAnyClose(user, employees, today)
    );
  }
  if (tab === Tab.password) return true;
  if (tab === Tab.status) return canSeeStatusSummary(user, employees, today);
  if (tab === Tab.shifts) return canSeeShifts(user, employees, today);
  if (tab === Tab.overtime) return canSeeOvertime(user, employees, today);
  if (tab === Tab.closing) return canSeeClosing(user);
  if (tab === Tab.audit) return canSeeAuditLogs(user);
  if (tab === Tab.employees) return canSeeEmployees(user);
  if (tab === Tab.company) return canSeeCompany(user);
  if (tab === Tab.workStyles) return canSeeWorkStyles(user);
  const requiredRole: Role = tab === Tab.data ? "admin" : "employee";
  return user.roles.includes(requiredRole);
}

type AppProps = Readonly<{
  store: CollectionStore;
  session?: Session;
  /** ブラウザの保存の容量を使っている割合（0から1）。分からない時は undefined。AC-K19 */
  storageUsage?: () => number | undefined;
}>;

/**
 * 開いた時のログインの状態を決める。端末に残したログインは、期限、パスワードの変更、役割、自動ログアウトの時間を確かめる（AC-K78）
 * - resumedId：端末に残したログインで開いた人。監査ログに残す
 * - idleId：自動ログアウトの時間より長く操作が無かった人。理由を出してログアウトする
 */
function openingOf(
  dependencies: Dependencies,
  session: Session,
): Readonly<{
  userId: string | undefined;
  resumedId?: string | undefined;
  idleId?: string | undefined;
}> {
  const userId = session.get();
  const remembered = session.remembered();
  if (userId === undefined || remembered === undefined) return { userId };
  const problem = rememberedLoginProblemOf(dependencies, userId, remembered);
  if (problem === "ended") {
    session.clear();
    return { userId: undefined };
  }
  if (problem === "idle") return { userId: undefined, idleId: userId };
  if (!session.resumed()) return { userId };
  // このタブでのログインにして、同じタブで開き直した時に監査ログを重ねない
  session.set(userId, remembered);
  return { userId, resumedId: userId };
}

export function App({
  store,
  session: givenSession,
  storageUsage = () => undefined,
}: AppProps) {
  const state = useAppState(store);
  const [session] = useState(() => givenSession ?? createMemorySession());
  // 端末に残したログインは、最初の描画の前に確かめる。後から上長などになった人の画面を、一瞬でも描かないように（AC-K78）
  const [opening] = useState(() => openingOf(state.dependencies, session));
  const [userId, setUserId] = useState(opening.userId);
  const [tab, setTab] = useState<Tab>(Tab.punch);
  // ログインした後に最初に出る画面。法令の知らせの帯をここに出す。AC-K107
  const [homeTab, setHomeTab] = useState<Tab>(Tab.punch);
  const [noticesOpen, setNoticesOpen] = useState(false);
  // スマートフォンの下の帯で「その他」を開いているか
  const [moreOpen, setMoreOpen] = useState(false);
  // 保存していないシフトの変更。勤務表などを見に行って戻っても残し、ログアウトすると消す。AC-B45
  const [shiftDrafts, setShiftDrafts] = useState<ShiftDrafts>({});
  // 開き直した一覧は、いつも上から見せる。前に下まで動かした所が残ると、上の画面が隠れて見える（D-096）
  // 下にまだ画面がある間は、一覧の下の端を濃くし、縦に動くと分かるようにする（表の右の端の AC-K58 と同じ）
  // パソコンの左の帯も、画面が低い時は帯の中を縦に動かすので、同じ印を出す
  const navRef = useRef<HTMLElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  useLayoutEffect(() => {
    if (moreOpen && navRef.current) navRef.current.scrollTop = 0;
  }, [moreOpen]);
  useLayoutEffect(() => {
    const list = navRef.current;
    if (!list) return;
    // 端まで動かした時の小数の誤差は、動かし切ったとみなす
    const measure = () =>
      setMoreBelow(list.scrollHeight - list.clientHeight - list.scrollTop > 1);
    measure();
    list.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      list.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [moreOpen, userId]);
  // 同じ誤りを続けて出した時も見分けられるよう、文と一緒に、出すたびに新しくなる物として持つ（D-099）
  const [shownError, setShownError] = useState<Readonly<{ message: string }>>();
  const error = shownError?.message;
  const setError = useCallback(
    (message: string | undefined) =>
      setShownError(message === undefined ? undefined : { message }),
    [],
  );
  // ログインの前の、済んだことの知らせ（試しのデータを読み込んだ時など）
  const [startShown, showStart] = useStatusMessage();
  // ログインの欄へ移る求め。試しのデータを読み込んだ時とログアウトした時に増やす
  const [loginFocus, setLoginFocus] = useState(0);
  // タブを押した時だけ、中の画面の見出しへ移る。最初の表示やログインでは移らない
  const [tabChosen, setTabChosen] = useState(0);
  // 知らせから開いた打刻修正の日。開くたびに数を増やし、申請の画面をその日で開き直す（X-09）
  // 知らせから開く打刻修正の日。1回開いたら、ログインし直しやタブの選び直しで消す。AC-K50
  const [correction, setCorrection] = useState<{
    date: string | undefined;
    n: number;
    /** 勤務表の要確認の日から開いた時の、申請の日と種類（PURE の P-6、AC-K73） */
    prefill?: RequestPrefill | undefined;
  }>();
  const clearCorrection = () =>
    setCorrection((c) =>
      c?.date || c?.prefill ? { date: undefined, n: c.n + 1 } : c,
    );
  // 人の名前から開いた勤務表と、開く前の画面。開いている間は元の画面を隠して残し、
  // 戻ると、選んだ月、絞り込み、出していた人のまま、押した名前の所から続けられる。AC-K91
  const [visit, setVisit] = useState<{
    n: number;
    pressed?: PressedName;
    from?: Tab;
    /** 勤務表から元の画面へ戻った後か */
    returned?: boolean;
  }>({ n: 0 });
  const clearVisit = () =>
    // n も進め、勤務表のタブを押し直した時は、自分の今月から開き直す
    setVisit((v) => (v.pressed === undefined ? v : { n: v.n + 1 }));
  const panelRef = useRef<HTMLDivElement>(null);
  // 誤りは画面の上に出るので、下の欄で操作した時も見えるところまで動く
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!shownError) return;
    alertRef.current?.scrollIntoView?.({ block: "center" });
    alertRef.current?.focus();
  }, [shownError]);
  useEffect(() => {
    if (loginFocus === 0) return;
    const field = document.getElementById(loginIdFieldId);
    field?.scrollIntoView?.({ block: "center" });
    field?.focus();
  }, [loginFocus]);
  // 入った時は、画面のいちばん上から見せる。ログインの欄まで動かした分が残ると、上の帯と知らせが隠れる
  useEffect(() => {
    if (userId !== undefined) document.documentElement.scrollTop = 0;
  }, [userId]);
  // 役割を選ぶ欄へ移る求め。試しのデータを読み込んだ時に増やす。AC-K42
  const [tryFocus, setTryFocus] = useState(0);
  useEffect(() => {
    if (tryFocus === 0) return;
    const button = document.getElementById(tryAsFirstButtonId);
    button?.scrollIntoView?.({ block: "center" });
    button?.focus();
  }, [tryFocus]);
  useEffect(() => {
    if (tabChosen === 0) return;
    // 名前から開いた勤務表から戻った時は、見出しではなく、押した名前へ戻す
    const name = visit.returned ? visit.pressed?.button : undefined;
    if (name?.isConnected) {
      name.scrollIntoView?.({ block: "center" });
      name.focus();
      return;
    }
    const heading = panelRef.current?.querySelector<HTMLElement>("h2");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [tabChosen]);
  const employees = state.dependencies.repositories.employees.list();
  const today = toBusinessDate(state.dependencies.now());
  // 退職日を過ぎた人は、ログインの状態を戻さない。AC-H03
  const found = employees.find(({ id }) => id === userId);
  const user = found && !hasRetiredBy(found, today) ? found : undefined;
  const signedIn = user !== undefined;
  // 発行された仮のパスワードのままの人には、自分のパスワードを決める画面だけを出す。AC-K34
  const mustChange =
    user !== undefined && mustChangePassword(state.dependencies, user.id);
  const companyName =
    state.dependencies.repositories.settings.get().companyName;
  useEffect(() => {
    if (userId !== undefined && !signedIn) {
      session.clear();
      setUserId(undefined);
    }
  }, [session, userId, signedIn]);
  // 押したボタンが消えるなどで、キーボードと読み上げの位置が無くなった時は、中の画面の見出しへ戻す
  // 戻さないと、位置がページの先頭に飛び、続きの操作まで Tab を押し直すことになる。WCAG 2.4.3、受け入れ基準 AC-K32
  const lastFocused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const remember = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) {
        lastFocused.current = event.target;
      }
    };
    const restore = () => {
      const last = lastFocused.current;
      if (!last || last.isConnected) return;
      const active = document.activeElement;
      if (active !== null && active !== document.body) return;
      const heading = panel.querySelector<HTMLElement>("h2");
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(restore);
    observer.observe(panel, { childList: true, subtree: true });
    panel.addEventListener("focusin", remember);
    return () => {
      observer.disconnect();
      panel.removeEventListener("focusin", remember);
    };
  }, [signedIn]);
  const signIn = (
    employeeId: string,
    startTab: Tab = Tab.punch,
    remembered?: RememberedLogin,
  ) => {
    showStart(undefined);
    clearCorrection();
    clearVisit();
    session.set(employeeId, remembered);
    setUserId(employeeId);
    setTab(startTab);
    setHomeTab(startTab);
  };
  const signOut = (employee: Employee, idleMinutes?: number) => {
    let recorded = true;
    const failure = state.run(() => {
      recorded = logout(state.dependencies, employee.id, idleMinutes);
    });
    // 保存の容量がいっぱいでも、ログアウトは通し、記録を残せなかったことを出す。AC-K14
    // 自動でログアウトした時は、次に使う人に理由を出す。AC-K66
    setError(
      failure ??
        (!recorded
          ? logoutUnrecordedMessage
          : idleMinutes !== undefined
            ? autoLogoutMessage(idleMinutes)
            : undefined),
    );
    session.clear();
    clearCorrection();
    setMoreOpen(false);
    setNoticesOpen(false);
    setUserId(undefined);
    setShiftDrafts({});
    setLoginFocus((count) => count + 1);
  };
  // 共用の端末で、操作が無いまま決めた分がたつと自動でログアウトする。要件 K-31、AC-K66
  const autoLogoutMinutes =
    state.dependencies.repositories.settings.get().autoLogoutMinutes;
  // 時計などで画面を描き直しても数え直さないよう、人の番号が変わった時だけ時計を置き直す
  const signedInId = user?.id;
  const expireRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    expireRef.current = () => {
      if (user !== undefined && autoLogoutMinutes !== undefined) {
        signOut(user, autoLogoutMinutes);
      }
    };
  });
  useEffect(() => {
    if (signedInId === undefined || autoLogoutMinutes === undefined) return;
    const delay = autoLogoutMinutes * 60_000;
    const expire = () => expireRef.current();
    let timer = window.setTimeout(expire, delay);
    const restart = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, delay);
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    events.forEach((name) =>
      window.addEventListener(name, restart, { passive: true }),
    );
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, restart));
    };
  }, [signedInId, autoLogoutMinutes]);
  // 端末に残したログインで開いた時は監査ログに残す。自動ログアウトの時間より長く操作が無かった時は、理由を出してログアウトを残す（AC-K78）
  const handledOpening = useRef(false);
  useEffect(() => {
    if (handledOpening.current) return;
    handledOpening.current = true;
    if (opening.resumedId !== undefined)
      state.run(() =>
        recordRememberedLoginResumed(state.dependencies, opening.resumedId!),
      );
    const idle = employees.find(({ id }) => id === opening.idleId);
    if (idle !== undefined && autoLogoutMinutes !== undefined)
      signOut(idle, autoLogoutMinutes);
  });
  // 端末に残したログインの、最後に操作した時を進める。書き込みは1分に1回まで
  useEffect(() => {
    if (signedInId === undefined || session.remembered() === undefined) return;
    let last = 0;
    const touch = () => {
      const now = state.dependencies.now().getTime();
      if (now - last < 60_000) return;
      last = now;
      session.touch(now);
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    events.forEach((name) =>
      window.addEventListener(name, touch, { passive: true }),
    );
    return () =>
      events.forEach((name) => window.removeEventListener(name, touch));
  }, [signedInId, session, state.dependencies]);
  // 本人が自分のパスワードを変えた時は、端末に残したログインを続ける。仮のパスワードの初回の変更で切れないように（AC-K78）
  const keepRememberedLogin = () => {
    const remembered = session.remembered();
    const credential =
      user && state.dependencies.repositories.credentials.find(user.id);
    if (user && remembered && credential)
      session.set(user.id, {
        ...remembered,
        credentialChangedAt: credential.changedAt,
      });
  };
  const demoLoaded = () => {
    showStart(
      `試しのデータを読み込みました。下の「役割を選んで試す」で役割を選ぶと、その人で入れます。番号で入る時は、従業員番号（E001 から E011 と、E021 から E040）とパスワード「${testPassword}」を入れます。`,
    );
    setTryFocus((count) => count + 1);
  };
  const tabs = Object.values(Tab).filter(
    (t) =>
      user !== undefined &&
      (canOpen(t, user, employees, toBusinessDate(state.dependencies.now())) ||
        // 代わりに申請した上長の分を、人事・労務やシステム管理者が承認する時も、承認のタブを出す。AC-D26
        (t === Tab.approval && pendingApprovals(state, user).length > 0)),
  );
  const approvalCount = user
    ? pendingApprovals(state, user).length +
      closesAwaitingApproval(state.dependencies, user).length
    : 0;
  // 差し戻されたことは、申請のタブを開くまで分からないので、件数で知らせる（新-99、AC-D37）
  const returnedCount = user
    ? returnedRequestsToFix(state.dependencies, user.id).length
    : 0;
  const countOf = (t: Tab) =>
    t === Tab.approval ? approvalCount : t === Tab.request ? returnedCount : 0;
  const labelOf = (t: Tab) =>
    countOf(t) === 0
      ? tabLabels[t]
      : `${tabLabels[t]}（${t === Tab.request ? "差し戻し" : ""}${countOf(t)}件）`;
  const shownTab = tabs.includes(tab) ? tab : Tab.punch;
  /** 日と種類を入れた申請の欄へ進む。勤務表の要確認の日（AC-K73）と休暇の画面（AC-K92）から使う */
  const openRequest = (prefill: RequestPrefill) => {
    setCorrection((c) => ({
      date: undefined,
      prefill,
      n: (c?.n ?? 0) + 1,
    }));
    setTab(Tab.request);
    setTabChosen((n) => n + 1);
  };
  // 名前から勤務表を開いている間は、元の画面も隠して残す
  const keeps = (t: Tab) =>
    shownTab === t || (shownTab === Tab.timesheet && visit.from === t);
  const goBack = () => {
    if (visit.from === undefined) return;
    setVisit((v) => ({ ...v, returned: true }));
    setTab(visit.from);
    setTabChosen((n) => n + 1);
  };
  const visibleIds = new Set(
    user &&
      visibleEmployeesOf(user, employees, timesheetWideRoles, today).map(
        ({ id }) => id,
      ),
  );
  const openTimesheet = {
    canOpen: (id: string) => visibleIds.has(id),
    open: (pressed: PressedName) => {
      setVisit((v) => ({ n: v.n + 1, pressed, from: shownTab }));
      setTab(Tab.timesheet);
      setTabChosen((n) => n + 1);
    },
  };
  const openTab = (t: Tab) => {
    clearCorrection();
    clearVisit();
    setTab(t);
    setMoreOpen(false);
    setTabChosen((n) => n + 1);
  };
  const barTabs = bottomBarTabs(tabs);
  // 知らせは、見える人の全員の勤怠から計算するので重い。データか時刻（分）が変わった時だけ計算し、画面の切り替えを待たせない
  const minute = Math.floor(state.dependencies.now().getTime() / 60_000);
  const noticeItems = useMemo(
    () =>
      user === undefined || mustChange
        ? []
        : noticeItemsFor(state, user, storageUsage()),
    // user と state は描くたびに作り直すので、中身が変わる元の値で見分ける
    [
      state.dependencies,
      state.revision,
      state.externalChanges,
      user?.id,
      mustChange,
      minute,
    ],
  );
  const noticeActions = user && {
    tabs,
    onOpenTab: openTab,
    onCorrect: (date: string) => {
      setCorrection((c) => ({ date, n: (c?.n ?? 0) + 1 }));
      setTab(Tab.request);
      setMoreOpen(false);
      setTabChosen((n) => n + 1);
    },
    timesheet: openTimesheet,
  };
  const openNotices = () => setNoticesOpen(true);
  // 出せるタブが1つもないまとまりは出さない。まとまりが1つだけの人（従業員だけの人など）には、まとまりの名前も出さない
  const shownGroups = tabGroups
    .map((group) => ({
      label: group.label,
      tabs: group.tabs.filter((t) => tabs.includes(t)),
    }))
    .filter((group) => group.tabs.length > 0);

  // 実証版の知らせは、画面のいちばん下の1行だけにまとめる。AC-K07。理由は docs/references/demo-notice-review.md
  const demoLine = (
    <p className="demo-line">
      実証版です。試しのデータで使ってください。データはこのブラウザの中だけに保存されます。計算の結果は保証せず、法令の判断の助言でもありません。
      <a href={`${import.meta.env.BASE_URL}#notice`}>ご利用にあたって</a>
    </p>
  );

  const signedInLine = (employee: Employee) => (
    <p className="signed-in">
      <span className="signed-in-name">
        {employee.name}（{employee.roles.map((r) => roleLabels[r]).join("、")}）
      </span>
      <button type="button" onClick={() => signOut(employee)}>
        ログアウト
      </button>
    </p>
  );

  const page = (
    <main>
      {/*
       * 画面の上は1本の帯にまとめ、仕事の画面がすぐ目に入るようにする。AC-K44
       * スマートフォンでは1行にし、会社の名前、ログインしている人、ログアウトは「その他」の中に出す。AC-K86
       */}
      <header className="app-bar">
        <div className="app-bar-title">
          {/* いちばん狭い幅では、後ろの語を目には出さず、お知らせのボタンの場所をあける。AC-K86 */}
          <h1>
            kynt-ai<span className="app-name-rest"> 勤怠管理</span>
          </h1>
          {companyName && <p className="company-name">{companyName}</p>}
        </div>
        <SiteSwitch />
        {user && !mustChange && (
          <NoticeButton
            count={noticeItems.length}
            open={noticesOpen}
            onOpen={openNotices}
          />
        )}
        {user && signedInLine(user)}
      </header>
      {noticesOpen && noticeActions && (
        <NoticePanel
          items={noticeItems}
          onClose={() => setNoticesOpen(false)}
          actions={noticeActions}
        />
      )}
      {error && (
        <p role="alert" id={errorMessageId} ref={alertRef} tabIndex={-1}>
          {error}
        </p>
      )}
      {!user ? (
        // ログインの欄は紹介より先に出し、ログアウトの後もすぐ入れられるようにする
        <>
          <div id="sign-in" tabIndex={-1}>
            {employees.length === 0 && (
              <StartPanel
                state={state}
                onError={setError}
                onDemoLoaded={demoLoaded}
                onStarted={(id) => signIn(id, firstSetupTab)}
              />
            )}
            <StatusMessage shown={startShown} />
            {employees.length > 0 && isDemoData(state.dependencies) && (
              <TryAsPanel state={state} onLogin={signIn} onError={setError} />
            )}
            {/* 従業員がまだいない時は、誰も入れないため、ログインの欄は出さない（使いやすさの採点 X-05） */}
            {employees.length > 0 && (
              <LoginPanel
                state={state}
                onLogin={(id, remembered) => signIn(id, Tab.punch, remembered)}
                onError={setError}
              />
            )}
          </div>
          <WelcomePanel />
        </>
      ) : (
        <>
          {mustChange ? (
            <FirstPasswordPanel
              state={state}
              user={user}
              onError={setError}
              onOwnPasswordChanged={keepRememberedLogin}
            />
          ) : (
            // パソコンでは、左に画面の切り替え、右に知らせと画面を並べる
            <div className="workspace">
              {noticeActions && (
                <NoticeBand
                  items={bandItemsOf(noticeItems, shownTab, homeTab)}
                  total={noticeItems.length}
                  onOpenPanel={openNotices}
                  actions={noticeActions}
                />
              )}
              {/*
               * パソコンでは左の帯、スマートフォンでは下の帯になる。どちらも同じ1つの nav で、見た目だけを変える
               * スマートフォンでは毎日使う4つだけを帯に置き、残りとログアウトは「その他」で開く一覧から選ぶ。AC-K41 AC-K55
               */}
              <nav
                ref={navRef}
                data-more-below={moreBelow || undefined}
                aria-label="画面の切り替え"
                className={moreOpen ? "tab-groups more-open" : "tab-groups"}
              >
                {shownGroups.map(({ label, tabs: groupTabs }, index) => (
                  <div
                    key={label}
                    role="group"
                    aria-labelledby={
                      shownGroups.length > 1 ? `tab-group-${index}` : undefined
                    }
                    className="tab-group"
                  >
                    {shownGroups.length > 1 && (
                      <span
                        id={`tab-group-${index}`}
                        className="tab-group-label"
                      >
                        {label}
                      </span>
                    )}
                    {groupTabs.map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={t === shownTab}
                        // 件数を丸の数字で出す時も、読み上げは「承認（2件）」にする。文字の間に空きが入らないよう、名前で渡す。AC-K89
                        aria-label={countOf(t) > 0 ? labelOf(t) : undefined}
                        className={
                          barTabs.includes(t) ? undefined : "tab-secondary"
                        }
                        // 並びはスマートフォンの下の帯だけで使う。パソコンの左の帯はまとまりの順のまま
                        style={
                          {
                            "--bar-order": barTabs.indexOf(t) + 1 || 50,
                          } as CSSProperties
                        }
                        onClick={() => openTab(t)}
                      >
                        <Icon name={t} />
                        {/* 件数は丸の数字で出し、下の帯でも「承認（2…」と切れないようにする。読み上げはボタンの名前で渡す。AC-K89 */}
                        {countOf(t) > 0 ? (
                          <span className="tab-label">
                            {tabLabels[t]}
                            {/* 数字は CSS で出し、見える文字を「承認」だけにして、読み上げの名前「承認（2件）」に含まれるようにする（WCAG 2.5.3） */}
                            <span
                              className="tab-count"
                              aria-hidden="true"
                              data-count={countOf(t)}
                            />
                          </span>
                        ) : (
                          <span className="tab-label">{labelOf(t)}</span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
                {/* 上の帯に出さない、会社の名前、ログインしている人、ログアウト。どの役割の人も、ここからログアウトする。AC-K55 */}
                {moreOpen && (
                  <div className="more-account">
                    {companyName && (
                      <p className="company-name">{companyName}</p>
                    )}
                    {signedInLine(user)}
                  </div>
                )}
                <button
                  type="button"
                  className="tab-more"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((open) => !open)}
                >
                  <Icon name={moreOpen ? "close" : "more"} />
                  <span className="tab-label">
                    {moreOpen ? "閉じる" : "その他"}
                  </span>
                </button>
              </nav>
              <OpenTimesheetContext.Provider value={openTimesheet}>
                <div ref={panelRef} className="panel-card">
                  <SetupSteps
                    state={state}
                    user={user}
                    shownTab={shownTab}
                    onOpen={openTab}
                  />
                  {shownTab === Tab.punch && (
                    <PunchPanel state={state} user={user} onError={setError} />
                  )}
                  {shownTab === Tab.timesheet && (
                    <TimesheetPanel
                      key={visit.n}
                      state={state}
                      user={user}
                      onError={setError}
                      initial={visit.pressed}
                      back={
                        visit.from && {
                          label: tabLabels[visit.from],
                          onBack: goBack,
                        }
                      }
                      onRequest={openRequest}
                    />
                  )}
                  {shownTab === Tab.request && (
                    <RequestPanel
                      key={correction?.n ?? 0}
                      state={state}
                      user={user}
                      onError={setError}
                      correctionDate={correction?.date}
                      prefill={correction?.prefill}
                    />
                  )}
                  {keeps(Tab.approval) && (
                    <div hidden={shownTab !== Tab.approval}>
                      <ApprovalPanel
                        state={state}
                        user={user}
                        onError={setError}
                      />
                    </div>
                  )}
                  {keeps(Tab.status) && (
                    <div hidden={shownTab !== Tab.status}>
                      <StatusPanel state={state} user={user} />
                    </div>
                  )}
                  {shownTab === Tab.shifts && (
                    <ShiftPanel
                      state={state}
                      user={user}
                      onError={setError}
                      drafts={shiftDrafts}
                      onDrafts={setShiftDrafts}
                    />
                  )}
                  {keeps(Tab.closing) && (
                    <div hidden={shownTab !== Tab.closing}>
                      <ClosingPanel
                        state={state}
                        user={user}
                        onError={setError}
                      />
                    </div>
                  )}
                  {keeps(Tab.audit) && (
                    <div hidden={shownTab !== Tab.audit}>
                      <AuditPanel
                        state={state}
                        user={user}
                        onError={setError}
                      />
                    </div>
                  )}
                  {shownTab === Tab.workStyles && (
                    <WorkStylesPanel
                      state={state}
                      user={user}
                      onError={setError}
                    />
                  )}
                  {shownTab === Tab.company && (
                    <CompanyPanel
                      state={state}
                      user={user}
                      onError={setError}
                    />
                  )}
                  {shownTab === Tab.employees && (
                    <EmployeesPanel
                      state={state}
                      user={user}
                      onError={setError}
                    />
                  )}
                  {shownTab === Tab.data && (
                    <DataPanel
                      state={state}
                      user={user}
                      onError={setError}
                      storageUsage={storageUsage}
                    />
                  )}
                  {shownTab === Tab.leave && (
                    <LeavePanel
                      state={state}
                      user={user}
                      onError={setError}
                      onRequest={openRequest}
                    />
                  )}
                  {keeps(Tab.overtime) && (
                    <div hidden={shownTab !== Tab.overtime}>
                      <OvertimePanel
                        state={state}
                        user={user}
                        onError={setError}
                      />
                    </div>
                  )}
                  {shownTab === Tab.password && (
                    <PasswordPanel
                      state={state}
                      user={user}
                      onError={setError}
                      onOwnPasswordChanged={keepRememberedLogin}
                    />
                  )}
                </div>
              </OpenTimesheetContext.Provider>
              <div className="page-foot">
                <p className="about-link">
                  <a href={featureReferenceUrl(manualSectionOfTab[shownTab])}>
                    この画面の使い方（機能リファレンス）
                  </a>
                  {"・"}
                  <a href={import.meta.env.BASE_URL}>kynt-ai の紹介と試し方</a>
                </p>
                <OutOfScopeList />
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
  // 誤りのある欄の印を、今出ている誤りの文と合わせるため、文を画面の中に渡す
  return (
    <ShownErrorContext.Provider value={error}>
      {page}
      <footer className="app-footer">
        {demoLine}
        <p className="hint">{versionLabel(buildInfo)}</p>
      </footer>
    </ShownErrorContext.Provider>
  );
}
