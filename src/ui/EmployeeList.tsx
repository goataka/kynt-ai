import { useEffect, useRef, useState } from "react";
import { toBusinessDate } from "../domain/business-date";
import {
  employeeOn,
  hasRetiredBy,
  workStyleIdOn,
  type Employee,
} from "../domain/employee";
import { roleLabels } from "../domain/role";
import { employeePlansOf, type EmployeePlan } from "../usecases/employee-plans";
import { ignoreRepeatedPress } from "./press-guard";
import { TableScroll } from "./TableScroll";
import type { AppState } from "./useAppState";
import { useMediaQuery } from "./useMediaQuery";

/** 一度に出す人数。1000人の会社でも、開いた時に待たせない */
const pageSize = 50;

/** 在籍の絞り。退職した人は、初めは出さない */
const membershipLabels = {
  employed: "在籍中",
  retired: "退職した人",
  all: "すべて",
} as const;
type Membership = keyof typeof membershipLabels;

function Plans({ plans }: Readonly<{ plans: readonly EmployeePlan[] }>) {
  return plans.map(({ text, needsAction }) => (
    <span
      key={text}
      className={needsAction ? "day-mark day-mark-attention" : "day-mark"}
    >
      {text}
    </span>
  ));
}

/**
 * 従業員の一覧。変える人を探し、これから変わることと、することの残っている人に気づくための表。AC-K53、AC-H22
 * 利用者：人を登録し、変える人事・労務とシステム管理者
 */
export function EmployeeList({
  state,
  everyone,
  styleName,
  onEdit,
}: Readonly<{
  state: AppState;
  everyone: readonly Employee[];
  styleName: (id: string) => string;
  /** button は、やめた時に戻る所 */
  onEdit: (employee: Employee, button: HTMLElement) => void;
}>) {
  const { dependencies } = state;
  const today = toBusinessDate(dependencies.now());
  const isPhone = useMediaQuery("(max-width: 600px)");
  // 人数が多い会社でも、番号か氏名か所属で探せるようにする（使いやすさの採点 X-08、AC-K53）
  const [query, setQuery] = useState("");
  const [membership, setMembership] = useState<Membership>("employed");
  const [plannedOnly, setPlannedOnly] = useState(false);
  const [showsAllColumns, setShowsAllColumns] = useState(false);
  const [shownCount, setShownCount] = useState(pageSize);
  // 「さらに見る」は出し切ると消えるので、足した初めの人へキーボードの位置を移す（AC-K32）
  const [firstAdded, setFirstAdded] = useState<string>();
  const addedRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (firstAdded !== undefined)
      addedRef.current?.focus({ preventScroll: true });
  }, [firstAdded]);

  const nameOf = (id: string | undefined) =>
    id === undefined
      ? "なし"
      : (everyone.find((employee) => employee.id === id)?.name ?? id);
  const words = query
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "");
  const members = everyone
    .filter(
      (employee) =>
        membership === "all" ||
        hasRetiredBy(employee, today) === (membership === "retired"),
    )
    .map((employee) => ({
      employee,
      now: employeeOn(employee, today),
      plans: employeePlansOf(dependencies, employee, today),
    }));
  const plannedCount = members.filter(({ plans }) => plans.length > 0).length;
  const matched = members.filter(
    ({ now, plans }) =>
      (!plannedOnly || plans.length > 0) &&
      words.every((word) =>
        [now.id, now.name, now.department].some((field) =>
          field.includes(word),
        ),
      ),
  );
  const shown = matched.slice(0, shownCount);
  const rest = matched.length - shown.length;
  /** 絞りを変えたら、初めの人から出し直す */
  const narrow = (change: () => void) => {
    change();
    setShownCount(pageSize);
    setFirstAdded(undefined);
  };
  const changeButton = (employee: Employee) => (
    // 行の番号を見える文字で繰り返さず、読み上げではどの人かが分かるようにする（X-08）
    <button
      type="button"
      className="nowrap"
      aria-label={`${employee.id}を変える`}
      onClick={(event) => {
        // 開いた欄の、押した所に来た物が、続けて押されないようにする（D-091）
        ignoreRepeatedPress(event);
        onEdit(employee, event.currentTarget);
      }}
    >
      変える
    </button>
  );
  const rowProps = ({ id }: Employee) =>
    id === firstAdded ? { ref: addedRef as never, tabIndex: -1 } : {};

  return (
    <>
      <div className="list-filters">
        {/* 名前に「所属」を入れると、登録の欄の「所属」と取り違えるため、探せる項目は説明に書く */}
        <label>
          一覧を絞り込む
          <input
            type="search"
            value={query}
            aria-describedby="employee-query-hint"
            onChange={(event) => narrow(() => setQuery(event.target.value))}
          />
        </label>
        <label>
          在籍
          <select
            value={membership}
            onChange={(event) =>
              narrow(() => setMembership(event.target.value as Membership))
            }
          >
            {Object.entries(membershipLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={plannedOnly}
            onChange={(event) =>
              narrow(() => setPlannedOnly(event.target.checked))
            }
          />
          {`予定や期限のある人だけ（${plannedCount}人）`}
        </label>
        {!isPhone && (
          <label>
            <input
              type="checkbox"
              checked={showsAllColumns}
              onChange={(event) => setShowsAllColumns(event.target.checked)}
            />
            すべての列を出す
          </label>
        )}
      </div>
      <p className="hint" id="employee-query-hint">
        番号、氏名、所属のどれかの一部を入れます。
      </p>
      <p className="hint" aria-live="polite">
        {matched.length === everyone.length
          ? `${everyone.length}人`
          : `${everyone.length}人のうち${matched.length}人`}
      </p>
      {matched.length === 0 ? (
        <p>当てはまる人はいません。</p>
      ) : isPhone ? (
        <ul className="employee-cards" aria-label="従業員の一覧">
          {shown.map(({ employee, now, plans }) => (
            <li key={employee.id} {...rowProps(employee)}>
              <span>
                <strong>{employee.name}</strong>{" "}
                <span className="hint">{employee.id}</span>
              </span>
              {changeButton(employee)}
              <span className="employee-card-detail">
                {now.department}、{styleName(workStyleIdOn(employee, today))}
                {employee.retireDate !== undefined &&
                  hasRetiredBy(employee, today) &&
                  `、${employee.retireDate}に退職`}
              </span>
              {plans.length > 0 && (
                <span className="employee-card-detail">
                  <Plans plans={plans} />
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <TableScroll label="従業員の一覧">
          <table className="employee-table">
            <caption>従業員の一覧</caption>
            <thead>
              <tr>
                <th>氏名と番号</th>
                <th>変更</th>
                {/* 狭いパソコンの幅でも横に動かさずに見えるよう、氏名の近くに置く */}
                <th>予定と期限</th>
                <th>所属</th>
                <th>上長</th>
                <th>勤務形態</th>
                <th>権限</th>
                {showsAllColumns && <th>入社日</th>}
                {showsAllColumns && <th>代理承認者</th>}
                {(showsAllColumns || membership !== "employed") && (
                  <th>退職日</th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map(({ employee, now, plans }) => (
                <tr key={employee.id} {...rowProps(employee)}>
                  <td className="nowrap">
                    <span>{employee.name}</span>{" "}
                    <span className="hint">{employee.id}</span>
                  </td>
                  <td>{changeButton(employee)}</td>
                  <td>
                    <Plans plans={plans} />
                  </td>
                  {/* 適用日を過ぎた異動は、新しい所属と上長で出す。先の異動は「予定と期限」に出す（要件 H-06） */}
                  <td className="nowrap">{now.department}</td>
                  <td className="nowrap">{nameOf(now.managerId)}</td>
                  <td>{styleName(workStyleIdOn(employee, today))}</td>
                  <td>
                    {employee.roles.map((role) => roleLabels[role]).join("、")}
                  </td>
                  {showsAllColumns && (
                    <td className="nowrap">{employee.hireDate}</td>
                  )}
                  {showsAllColumns && (
                    <td className="nowrap">{nameOf(employee.delegateId)}</td>
                  )}
                  {(showsAllColumns || membership !== "employed") && (
                    <td className="nowrap">{employee.retireDate ?? ""}</td>
                  )}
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
            ignoreRepeatedPress(event);
            setFirstAdded(matched[shownCount]?.employee.id);
            setShownCount((count) => count + pageSize);
          }}
        >
          さらに{Math.min(rest, pageSize)}人を見る（残り{rest}人）
        </button>
      )}
    </>
  );
}
