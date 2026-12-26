import { createContext, useContext, type ReactNode } from "react";

/** 人の名前から開く勤務表。どの人の、どの月か */
export type TimesheetTarget = Readonly<{ employeeId: string; month: string }>;

/** 押した名前。同じ人が何か所にも出る画面で、戻った時に同じ所へ位置を戻すため、何番目かも持つ */
export type PressedName = TimesheetTarget & Readonly<{ index: number }>;

type OpenTimesheet = Readonly<{
  /** 見る人が、その人の勤務表を見られるか（要件 J-02） */
  canOpen: (employeeId: string) => boolean;
  open: (pressed: PressedName) => void;
}>;

/** 画面ごとに同じ操作を渡さずに済むよう、画面の外側で決めたものを名前のボタンが使う */
export const OpenTimesheetContext = createContext<OpenTimesheet | undefined>(
  undefined,
);

const namesOf = (employeeId: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-person]")].filter(
    (button) => button.dataset.person === employeeId,
  );

/** 押した名前のボタン。並びが変わって同じ番目が無い時は、その人の初めのボタン */
export const findPressedName = ({ employeeId, index }: PressedName) =>
  namesOf(employeeId)[index] ?? namesOf(employeeId)[0];

/**
 * その人のその月の勤務表を開くボタン。中の文字は、人の名前か「勤務表を見る」
 * 気になる人を見つけてから、勤務表のタブで人と月を選び直さずに中身を確かめられるようにする。AC-K91
 * 勤務表を見られない人には、押せない文字のまま出す
 */
export function PersonTimesheet({
  employeeId,
  month,
  label,
  children,
}: TimesheetTarget &
  Readonly<{
    /** 読み上げの名前。中の文字だけでは誰の勤務表か分からない時に渡す */
    label?: string;
    children: ReactNode;
  }>) {
  const timesheet = useContext(OpenTimesheetContext);
  if (!timesheet?.canOpen(employeeId)) return <>{children}</>;
  return (
    <button
      type="button"
      className="person-link"
      title={`${month}の勤務表を開く`}
      aria-label={label}
      data-person={employeeId}
      onClick={(event) =>
        timesheet.open({
          employeeId,
          month,
          index: namesOf(employeeId).indexOf(event.currentTarget),
        })
      }
    >
      {children}
    </button>
  );
}
