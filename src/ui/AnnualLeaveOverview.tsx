import { useEffect, useRef, useState } from "react";
import {
  annualLeaveAmountText,
  requiredAnnualLeaveDays,
} from "../domain/leave";
import {
  annualLeaveOverviewOf,
  type AnnualLeaveOverviewRow,
} from "../usecases/annual-leave-overview";
import { familyLeaveDayHoursOn } from "../usecases/family-leave";
import { ignoreRepeatedPress } from "./press-guard";
import { TableScroll } from "./TableScroll";
import type { AppState } from "./useAppState";
import { useMediaQuery } from "./useMediaQuery";

/** 一度に出す人数。1000人の会社でも、表を開いた時に待たせない */
const pageSize = 50;
const millisecondsPerDay = 24 * 60 * 60 * 1000;
const daysUntil = (today: string, date: string) =>
  (Date.parse(date) - Date.parse(today)) / millisecondsPerDay;

/** 5日のうち取った分を、5つの升で見せる。半日は左の半分だけ塗る。飾りなので、読み上げは横の文にする */
function TakenSquares({ days }: Readonly<{ days: number }>) {
  return (
    <span className="leave-squares" aria-hidden="true">
      {Array.from({ length: requiredAnnualLeaveDays }, (_, index) => {
        const filled = days - index;
        return (
          <span
            key={index}
            className={
              filled >= 1 ? "is-full" : filled >= 0.5 ? "is-half" : undefined
            }
          />
        );
      })}
    </span>
  );
}

/** まだ5日を取っていない人の、承認済みの予定と申請中の日は、取るまで取得に入れないので、分けて添える（D-024） */
function comingTextOf({
  takenDays,
  plannedDays,
  pendingDays,
}: AnnualLeaveOverviewRow["progress"]) {
  if (takenDays >= requiredAnnualLeaveDays) return undefined;
  const coming = [
    plannedDays > 0 && `予定${plannedDays}日`,
    pendingDays > 0 && `申請中${pendingDays}日`,
  ].filter((text) => text !== false);
  return coming.length > 0 ? `（${coming.join("、")}）` : undefined;
}

/**
 * 全員の年5日の取得と残り。人事・労務の休暇のタブのいちばん上に出す。AC-E47
 * 利用者：年5日に足りない人を、期限の前に見つけて時季を指定する人事・労務。労働基準法第39条第7項
 */
export function AnnualLeaveOverview({
  state,
  onDesignate,
}: Readonly<{
  state: AppState;
  /** その人を選んだ形で、時季を指定する欄へ進む */
  onDesignate: (employeeId: string) => void;
}>) {
  const { dependencies } = state;
  const isPhone = useMediaQuery("(max-width: 600px)");
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [shortOnly, setShortOnly] = useState(false);
  const [shown, setShown] = useState(pageSize);
  // 「さらに見る」は出し切ると消えるので、足した初めの人へキーボードの位置を移す（AC-K32）
  const [firstAdded, setFirstAdded] = useState<string>();
  const addedRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (firstAdded !== undefined)
      addedRef.current?.focus({ preventScroll: true });
  }, [firstAdded]);

  const { today, rows: all, others } = annualLeaveOverviewOf(dependencies);
  const isShort = ({ progress }: AnnualLeaveOverviewRow) =>
    progress.shortage > 0;
  const shortCount = all.filter(isShort).length;
  const word = query.trim();
  const matched = all.filter(
    (row) =>
      (row.employee.id.includes(word) || row.employee.name.includes(word)) &&
      (department === "" || row.employee.department === department) &&
      (!shortOnly || isShort(row)),
  );
  const rows = matched.slice(0, shown);
  const rest = matched.length - rows.length;
  /** 絞りを変えたら、初めの人から出し直す */
  const narrow = (change: () => void) => {
    change();
    setShown(pageSize);
    setFirstAdded(undefined);
  };

  const viewOf = (row: AnnualLeaveOverviewRow) => {
    const { employee, progress, expiring } = row;
    const dayHours = familyLeaveDayHoursOn(dependencies, employee, today);
    const text = (days: number) => annualLeaveAmountText(days, dayHours);
    return {
      row,
      ref: employee.id === firstAdded ? addedRef : undefined,
      taken: (
        <>
          <TakenSquares days={progress.takenDays} />{" "}
          <span className="sr-only">{requiredAnnualLeaveDays}日のうち</span>
          {progress.takenDays}日
        </>
      ),
      left: (
        <>
          {progress.takenDays >= requiredAnnualLeaveDays
            ? "済み"
            : `あと${requiredAnnualLeaveDays - progress.takenDays}日`}
          {/* 下の行に送り、列を広げない */}
          {comingTextOf(progress) && (
            <span className="leave-coming hint">{comingTextOf(progress)}</span>
          )}
        </>
      ),
      deadline: (
        <>
          {progress.lastDay}まで
          {progress.needsNotice && (
            <>
              {" "}
              <span className="day-mark day-mark-attention">
                {progress.lastDay === today
                  ? "今日まで"
                  : `残り${daysUntil(today, progress.lastDay)}日間`}
              </span>
            </>
          )}
        </>
      ),
      remaining: text(row.remaining),
      expiring: expiring && `${text(expiring.days)}（${expiring.lastDay}まで）`,
      action:
        progress.shortage >= 1 ? (
          <button
            type="button"
            aria-label={`${employee.name}の時季指定へ`}
            onClick={(event) => {
              // 移った先で、押した所に来たリンクやボタンが、続けて押されないようにする（D-091）
              ignoreRepeatedPress(event);
              onDesignate(employee.id);
            }}
          >
            時季指定へ
          </button>
        ) : progress.shortage > 0 ? (
          "半日の申請を本人に頼む"
        ) : undefined,
    };
  };
  const views = rows.map(viewOf);

  return (
    <section
      className="leave-overview"
      aria-labelledby="leave-overview-heading"
    >
      <h3 id="leave-overview-heading">全員の年5日の取得と残り</h3>
      <div className="list-filters">
        <label>
          全員の検索（番号か氏名）
          <input
            type="search"
            value={query}
            onChange={(e) => narrow(() => setQuery(e.target.value))}
          />
        </label>
        <label>
          所属
          <select
            value={department}
            onChange={(e) => narrow(() => setDepartment(e.target.value))}
          >
            <option value="">すべて</option>
            {[...new Set(all.map(({ employee }) => employee.department))]
              .toSorted()
              .map((name) => (
                <option key={name}>{name}</option>
              ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={shortOnly}
            onChange={(e) => narrow(() => setShortOnly(e.target.checked))}
          />
          {`5日に足りない人だけ（${shortCount}人）`}
        </label>
      </div>
      {shortCount === 0 && all.length > 0 && (
        <p>5日に足りない人はいません（承認済みの予定と申請中の日を含む）。</p>
      )}
      {matched.length === 0 ? (
        <p>
          {all.length === 0
            ? "年5日の取得が必要な人はいません。"
            : "当てはまる人はいません。"}
        </p>
      ) : isPhone ? (
        <ul className="leave-people" aria-label="全員の年5日の取得と残り">
          {views.map(({ row: { employee }, ref, ...view }) => (
            <li
              key={employee.id}
              ref={ref as React.RefObject<HTMLLIElement> | undefined}
              tabIndex={ref && -1}
            >
              <span>
                <strong>{employee.name}</strong>{" "}
                <span className="hint">{employee.department}</span>
              </span>
              <span className="leave-people-end">残り {view.remaining}</span>
              <span>{view.taken}</span>
              <span className="leave-people-end">{view.left}</span>
              <span>{view.deadline}</span>
              <span className="leave-people-end">{view.action}</span>
              {view.expiring && (
                <span className="leave-people-wide hint">
                  先に時効になる分 {view.expiring}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <TableScroll label="全員の年5日の取得と残り">
          <table
            className="leave-overview-table"
            aria-labelledby="leave-overview-heading"
          >
            <thead>
              <tr>
                <th>氏名</th>
                <th>所属</th>
                <th>年5日の取得</th>
                <th>あと</th>
                <th>期限</th>
                <th className="num">残り</th>
                <th>先に時効になる分</th>
                <th className="action-column">操作</th>
              </tr>
            </thead>
            <tbody>
              {views.map(({ row: { employee }, ref, ...view }) => (
                <tr
                  key={employee.id}
                  ref={ref as React.RefObject<HTMLTableRowElement> | undefined}
                  tabIndex={ref && -1}
                >
                  <td>{employee.name}</td>
                  <td>{employee.department}</td>
                  <td>{view.taken}</td>
                  <td>{view.left}</td>
                  <td>{view.deadline}</td>
                  <td className="num">{view.remaining}</td>
                  <td>{view.expiring ?? "なし"}</td>
                  <td className="action-column">{view.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {rest > 0 && (
        <button
          type="button"
          onClick={(event) => {
            // 押した所には、足した人の「時季指定へ」が来る
            ignoreRepeatedPress(event);
            setFirstAdded(matched[shown]?.employee.id);
            setShown((count) => count + pageSize);
          }}
        >
          さらに{Math.min(rest, pageSize)}人を見る（残り{rest}人）
        </button>
      )}
      <details className="history">
        <summary>並び順と数え方</summary>
        <p className="hint">
          足りない人を先に、期限の近い順に並べます。取得は今日までに取った日で、半日は0.5日、時間単位は数えません。
        </p>
      </details>
      {others.length > 0 && (
        <details className="history">
          <summary>年5日の対象でない人（{others.length}人）</summary>
          <ul aria-label="年5日の対象でない人">
            {others.map(({ employee, hasGrant, remaining }) => (
              <li key={employee.id}>
                {employee.name}（{employee.department}）：
                {hasGrant
                  ? `付与が10日未満。残り${annualLeaveAmountText(remaining, familyLeaveDayHoursOn(dependencies, employee, today))}`
                  : "まだ付与がありません"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
