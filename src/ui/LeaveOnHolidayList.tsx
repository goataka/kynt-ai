import { useState } from "react";
import type { Dependencies } from "../usecases/dependencies";
import { allRestsTurnedHolidayOf } from "../usecases/leave-on-holiday";

/**
 * 承認された休暇か代休の日が、今の決まりでは休日になっている分の一覧。人事・労務の休暇のタブに出す。AC-E50、D-110
 * 前の版で休日に承認された分（D-109）も、ここで探せる。全員の全部の休暇を見るので、開いた時だけ調べる
 */
export function LeaveOnHolidayList({
  dependencies,
}: Readonly<{ dependencies: Dependencies }>) {
  const [open, setOpen] = useState(false);
  const rests = open ? allRestsTurnedHolidayOf(dependencies) : [];
  return (
    <details
      className="history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>休日になっている休暇の日を探す</summary>
      {rests.length === 0 ? (
        <p>休日になっている、承認された休暇と代休はありません。</p>
      ) : (
        <>
          <p className="hint">
            承認された休暇か代休の日が、今の決まりでは休日です。休まないのに、残りが減っています。シフトの割り当てか、休日の決まりを見直します。
          </p>
          <ul aria-label="休日になっている休暇の日">
            {rests.map(({ employee, date, label }) => (
              <li key={`${employee.id}:${date}:${label}`}>
                {employee.name}（{employee.id}）：{date}（{label}）
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
