// ログインの後に出すタブの名前と、使う場面でのまとまり

export const Tab = {
  punch: "punch",
  timesheet: "timesheet",
  request: "request",
  leave: "leave",
  overtime: "overtime",
  approval: "approval",
  status: "status",
  shifts: "shifts",
  closing: "closing",
  audit: "audit",
  employees: "employees",
  company: "company",
  workStyles: "workStyles",
  data: "data",
  password: "password",
} as const;
export type Tab = (typeof Tab)[keyof typeof Tab];

export const tabLabels: Readonly<Record<Tab, string>> = {
  punch: "打刻",
  timesheet: "勤務表",
  request: "申請",
  leave: "休暇",
  overtime: "36協定",
  approval: "承認",
  status: "状況",
  shifts: "シフト",
  closing: "締めと出力",
  audit: "監査ログ",
  employees: "従業員",
  company: "会社のルール",
  workStyles: "勤務形態",
  data: "データ管理",
  password: "パスワード",
};

/**
 * タブを使う場面でまとめる。人事やシステム管理者は13から15個のタブが出るので、
 * まとまりの名前を添えて、探す範囲を狭める。AC-K41
 * まとまりは4つまで、1つのまとまりの画面は5つまで（docs/design/visual-guidelines.md の「画面の骨格」）
 */
export const tabGroups: readonly Readonly<{
  label: string;
  tabs: readonly Tab[];
}>[] = [
  {
    label: "自分の勤務",
    tabs: [Tab.punch, Tab.timesheet, Tab.request, Tab.leave, Tab.password],
  },
  {
    label: "部下とチーム",
    tabs: [Tab.approval, Tab.status, Tab.shifts, Tab.overtime],
  },
  {
    label: "締めと記録",
    tabs: [Tab.closing, Tab.audit, Tab.data],
  },
  {
    label: "会社の設定",
    tabs: [Tab.employees, Tab.company, Tab.workStyles],
  },
];

/**
 * スマートフォンの下の帯に置く画面の順。その人が開ける画面のうち、先頭から4つを帯に置き、
 * 残りは「その他」から開く。毎日使う画面ほど前に置く。AC-K55
 */
export const bottomBarOrder: readonly Tab[] = [
  Tab.punch,
  Tab.approval,
  Tab.timesheet,
  Tab.request,
  Tab.status,
  Tab.leave,
  Tab.shifts,
  Tab.closing,
  Tab.employees,
  Tab.audit,
  Tab.overtime,
  Tab.company,
  Tab.workStyles,
  Tab.data,
  Tab.password,
];

/** 下の帯に置く画面。開ける画面が5つまでなら全部を置き、「その他」は出さない */
export function bottomBarTabs(tabs: readonly Tab[]): readonly Tab[] {
  if (tabs.length <= 5) return tabs;
  return bottomBarOrder.filter((t) => tabs.includes(t)).slice(0, 4);
}
