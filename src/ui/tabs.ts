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
  company: "休日と休暇",
  workStyles: "勤務形態",
  data: "データ管理",
  password: "パスワード",
};

/**
 * タブを使う場面でまとめる。人事やシステム管理者は13から15個のタブが出るので、
 * まとまりの名前を添えて、探す範囲を狭める。AC-K41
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
    label: "会社の管理",
    tabs: [
      Tab.closing,
      Tab.employees,
      Tab.company,
      Tab.workStyles,
      Tab.audit,
      Tab.data,
    ],
  },
];
