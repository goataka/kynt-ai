import { useState } from "react";
import { loadDemoData } from "../demo/demo-data";
import { roleLabels, type Role } from "../domain/role";
import type { CollectionStore } from "../data/collection-store";
import { approverIdsFor } from "../domain/approval";
import type { Employee } from "../domain/employee";
import { logout } from "../usecases/auth";
import { ApprovalPanel, pendingApprovals } from "./ApprovalPanel";
import { LoginPanel } from "./LoginPanel";
import { PasswordPanel } from "./PasswordPanel";
import { createMemorySession, type Session } from "./session";
import { DataPanel } from "./DataPanel";
import { RequestPanel } from "./RequestPanel";
import { PunchPanel } from "./PunchPanel";
import { TimesheetPanel } from "./TimesheetPanel";
import { useAppState } from "./useAppState";

const Tab = {
  punch: "punch",
  timesheet: "timesheet",
  request: "request",
  approval: "approval",
  data: "data",
  password: "password",
} as const;
type Tab = (typeof Tab)[keyof typeof Tab];

const tabLabels: Readonly<Record<Tab, string>> = {
  punch: "打刻",
  timesheet: "勤務表",
  request: "申請",
  approval: "承認",
  data: "データ管理",
  password: "パスワード",
};

function canOpen(tab: Tab, user: Employee, employees: readonly Employee[]) {
  if (tab === Tab.approval) {
    return employees.some((e) =>
      approverIdsFor(e.id, employees).includes(user.id),
    );
  }
  if (tab === Tab.password) return true;
  const requiredRole: Role = tab === Tab.data ? "admin" : "employee";
  return user.roles.includes(requiredRole);
}

type AppProps = Readonly<{ store: CollectionStore; session?: Session }>;

export function App({ store, session: givenSession }: AppProps) {
  const state = useAppState(store);
  const [session] = useState(() => givenSession ?? createMemorySession());
  const [userId, setUserId] = useState(session.get);
  const [tab, setTab] = useState<Tab>(Tab.punch);
  const [error, setError] = useState<string>();
  const employees = state.dependencies.repositories.employees.list();
  const user = employees.find(({ id }) => id === userId);
  const signIn = (employeeId: string) => {
    session.set(employeeId);
    setUserId(employeeId);
    setTab(Tab.punch);
  };
  const signOut = (employee: Employee) => {
    setError(state.run(() => logout(state.dependencies, employee.id)));
    session.clear();
    setUserId(undefined);
  };
  const tabs = Object.values(Tab).filter(
    (t) => user !== undefined && canOpen(t, user, employees),
  );
  const approvalCount = user ? pendingApprovals(state, user).length : 0;
  const labelOf = (t: Tab) =>
    t === Tab.approval && approvalCount > 0
      ? `${tabLabels[t]}（${approvalCount}件）`
      : tabLabels[t];
  const shownTab = tabs.includes(tab) ? tab : Tab.punch;

  return (
    <main>
      <h1>kynt-ai 勤怠管理</h1>
      <p className="notice">
        実証版です。試しのデータだけを入れてください。データはこのブラウザの中にだけ保存され、サーバーには送られません。
      </p>
      {error && <p role="alert">{error}</p>}
      {!user ? (
        <>
          {employees.length === 0 && (
            <section aria-labelledby="start-heading">
              <h2 id="start-heading">はじめに</h2>
              <p>
                まだ従業員がいません。試しのデータを読み込むと、すぐに使えます。
              </p>
              <button
                type="button"
                onClick={() =>
                  void state
                    .runAsync(() => loadDemoData(state.dependencies))
                    .then(setError)
                }
              >
                試しのデータを読み込む
              </button>
            </section>
          )}
          <LoginPanel state={state} onLogin={signIn} onError={setError} />
        </>
      ) : (
        <>
          <p className="signed-in">
            {user.name}（{user.roles.map((r) => roleLabels[r]).join("、")}）
            <button type="button" onClick={() => signOut(user)}>
              ログアウト
            </button>
          </p>
          <nav>
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={t === shownTab}
                onClick={() => setTab(t)}
              >
                {labelOf(t)}
              </button>
            ))}
          </nav>
          {shownTab === Tab.punch && (
            <PunchPanel state={state} user={user} onError={setError} />
          )}
          {shownTab === Tab.timesheet && (
            <TimesheetPanel state={state} user={user} />
          )}
          {shownTab === Tab.request && (
            <RequestPanel state={state} user={user} onError={setError} />
          )}
          {shownTab === Tab.approval && (
            <ApprovalPanel state={state} user={user} onError={setError} />
          )}
          {shownTab === Tab.data && (
            <DataPanel state={state} onError={setError} />
          )}
          {shownTab === Tab.password && (
            <PasswordPanel state={state} user={user} onError={setError} />
          )}
        </>
      )}
    </main>
  );
}
