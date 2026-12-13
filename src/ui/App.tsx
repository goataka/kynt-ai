import { useState } from "react";
import { loadDemoEmployees } from "../demo/demo-data";
import { roleLabels, type Role } from "../domain/role";
import type { CollectionStore } from "../data/collection-store";
import { approverIdsFor } from "../domain/approval";
import type { Employee } from "../domain/employee";
import { ApprovalPanel, pendingApprovals } from "./ApprovalPanel";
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
} as const;
type Tab = (typeof Tab)[keyof typeof Tab];

const tabLabels: Readonly<Record<Tab, string>> = {
  punch: "打刻",
  timesheet: "勤務表",
  request: "申請",
  approval: "承認",
  data: "データ管理",
};

function canOpen(tab: Tab, user: Employee, employees: readonly Employee[]) {
  if (tab === Tab.approval) {
    return employees.some((e) =>
      approverIdsFor(e.id, employees).includes(user.id),
    );
  }
  const requiredRole: Role = tab === Tab.data ? "admin" : "employee";
  return user.roles.includes(requiredRole);
}

export function App({ store }: Readonly<{ store: CollectionStore }>) {
  const state = useAppState(store);
  const [userId, setUserId] = useState<string>();
  const [tab, setTab] = useState<Tab>(Tab.punch);
  const [error, setError] = useState<string>();
  const employees = state.dependencies.repositories.employees.list();
  const user = employees.find(({ id }) => id === userId) ?? employees[0];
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
        <button
          type="button"
          onClick={() =>
            setError(state.run(() => loadDemoEmployees(state.dependencies)))
          }
        >
          試しのデータを読み込む
        </button>
      ) : (
        <>
          <label>
            使う人
            <select value={user.id} onChange={(e) => setUserId(e.target.value)}>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}（
                  {employee.roles.map((r) => roleLabels[r]).join("、")}）
                </option>
              ))}
            </select>
          </label>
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
        </>
      )}
    </main>
  );
}
