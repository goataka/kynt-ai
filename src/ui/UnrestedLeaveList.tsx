import { useState } from "react";
import type { Dependencies } from "../usecases/dependencies";
import {
  allUnrestedLeavesOf,
  type UnrestedLeave,
} from "../usecases/unrested-leave";

const causeLabels: Readonly<Record<UnrestedLeave["cause"], string>> = {
  shift: "休日",
  legalHoliday: "休日",
  calendar: "休日",
  worked: "働いた",
  overnight: "前の日の勤務が0時を過ぎた",
  partly: "休むはずの時間も働いた",
};

/**
 * 承認された休暇か代休のうち、休日になった日と、働いた日の一覧。人事・労務の休暇のタブに出す。AC-E50、AC-E51、AC-E52、D-110、D-111、D-112
 * 前の版で休日に承認された分（D-109）も、ここで探せる。全員の全部の休暇を見るので、開いた時だけ調べる
 */
export function UnrestedLeaveList({
  dependencies,
}: Readonly<{ dependencies: Dependencies }>) {
  const [open, setOpen] = useState(false);
  const leaves = open ? allUnrestedLeavesOf(dependencies) : [];
  return (
    <details
      className="history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>休んだことにならない休暇の日を探す</summary>
      <p className="hint">
        承認された休暇か代休の日が、休日になったか、休むはずの時間に働いたものです。残りが減り、年次有給休暇の全日と半休は、年5日にも数えています。休めていない分を除いて数え、足りなければ別の日に取ってもらいます。
      </p>
      {leaves.length === 0 ? (
        <p>休んだことにならない休暇の日はありません。</p>
      ) : (
        <ul aria-label="休んだことにならない休暇の日">
          {leaves.map(({ employee, date, label, cause }) => (
            <li key={`${employee.id}:${date}:${label}`}>
              {employee.name}（{employee.id}）：{date}（{label}）、
              {causeLabels[cause]}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
