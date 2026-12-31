import type { Employee } from "../domain/employee";
import { backupReminderFor } from "../usecases/data-management";
import {
  rankedNoticesFor,
  type LabeledNotice,
  type NoticeKind,
} from "../usecases/notices";
import { currentMonthOf } from "../usecases/monthly-close";
import { storageWarningFor } from "./storage-notice";
import { Tab } from "./tabs";
import type { AppState } from "./useAppState";

/** 画面に出す知らせの1件。並びは、上限超過、法令で知らせるもの、打刻漏れなど、データの知らせの順。AC-K45 */
export type NoticeItem = Readonly<{
  message: string;
  level: LabeledNotice["level"];
  /** どの画面に帯で出すか。上限超過と、データを失う恐れのあるものは全部の画面。AC-K107 */
  place: "everywhere" | "legal" | "daily" | "panelOnly";
  /** 本人の打刻漏れの日。この日の打刻修正を開く */
  correctionDate: string | undefined;
  /** 直しに行く画面の候補。開けるものの先頭へ進む */
  tabs: readonly Tab[];
  /** だれの、どの月の勤務表を見れば分かるか */
  timesheet: Readonly<{ employeeId: string; month: string }> | undefined;
}>;

/** 知らせを直しに行く画面。開けない人には、次の候補か、その人の勤務表を出す */
const tabsOfKind: Readonly<Record<NoticeKind, readonly Tab[]>> = {
  agreement: [Tab.overtime],
  leave: [Tab.leave],
  // 直す所はシフト。シフトを組まない本人は、休暇のタブで残りを見る
  leaveShift: [Tab.shifts, Tab.leave],
  overtime: [Tab.overtime],
  healthInterview: [Tab.overtime],
  contract: [Tab.employees],
  socialInsurance: [Tab.employees],
  missingPunch: [],
  secondJob: [],
  nightWork: [],
  minor: [],
  proxyCorrection: [],
  nightStreak: [],
};

/**
 * ログインした人に見せる知らせの全部。年5日の有休など。AC-E04
 * システム管理者には、データを失わないための知らせも出す。容量の予告（AC-K19）と、書き出しの促し（AC-K18）
 */
export function noticeItemsFor(
  state: AppState,
  user: Employee,
  storageUsage: number | undefined,
): readonly NoticeItem[] {
  const month = currentMonthOf(state.dependencies);
  const storageWarning = storageWarningFor(user, storageUsage);
  const backupReminder = backupReminderFor(state.dependencies, user);
  const dataNotice = (message: string, place: NoticeItem["place"]) => ({
    message,
    level: "warning" as const,
    place,
    correctionDate: undefined,
    tabs: [Tab.data],
    timesheet: undefined,
  });
  return [
    ...rankedNoticesFor(state.dependencies, user).map(
      ({
        message,
        level,
        legal,
        correctionDate,
        kind,
        employeeId,
      }): NoticeItem => ({
        message,
        level,
        place: level === "violation" ? "everywhere" : legal ? "legal" : "daily",
        correctionDate,
        tabs: tabsOfKind[kind],
        timesheet: kind === "agreement" ? undefined : { employeeId, month },
      }),
    ),
    ...(storageWarning === undefined
      ? []
      : [dataNotice(storageWarning, "everywhere")]),
    ...(backupReminder === undefined
      ? []
      : [dataNotice(backupReminder, "panelOnly")]),
  ];
}

/**
 * 今の画面に帯で出す知らせ。主の操作を押し下げないよう、全部の画面に出すもののほかは、画面に関わる先頭の1件だけにする
 * 残りは件数で知らせ、上の帯の「お知らせ」で全部を読む。AC-K45、AC-K107
 * - ログインした後に最初に出る画面：いちばん先の知らせ
 * - 状況：法令で知らせるもの
 * - 打刻と勤務表：打刻漏れなど
 */
export function bandItemsOf(
  items: readonly NoticeItem[],
  tab: Tab,
  homeTab: Tab,
): readonly NoticeItem[] {
  const always = items.filter(({ place }) => place === "everywhere");
  const others = items.filter(({ place }) => place !== "everywhere");
  const first =
    tab === homeTab
      ? others[0]
      : tab === Tab.status
        ? others.find(({ place }) => place === "legal")
        : tab === Tab.punch || tab === Tab.timesheet
          ? others.find(({ place }) => place === "daily")
          : undefined;
  // 上限超過が出ている時は、ほかの1件は足さない。足すと、仕事の画面が下がる
  // 保存の容量の知らせだけの時は足す。足さないと、最初の画面から法令の知らせが消える
  if (always.some(({ level }) => level === "violation")) return always;
  return items.filter((item) => item === first || always.includes(item));
}
