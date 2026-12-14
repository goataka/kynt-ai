import { calculationBasisOf } from "../domain/calculation-basis";
import { daysOf, type Period } from "../domain/closing";
import { periodFrameMinutesOf } from "../domain/time-calculation";
import type { WorkStyle } from "../domain/work-style";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  style: WorkStyle;
  period: Period;
}>;

/**
 * 勤務表の時間ごとに、数え方と根拠の条文を出す。その人の勤務形態の数え方を出す
 * 要件 C-09、受け入れ基準 AC-C30〜AC-C32
 */
export function CalculationBasisList({ state, style, period }: Props) {
  const { calendar } = state.dependencies.repositories.settings.get();
  const basis = calculationBasisOf({
    style,
    legalHolidayWeekday: calendar.legalHolidayWeekday,
    frameMinutes: periodFrameMinutesOf(daysOf(period)),
  });
  return (
    <details>
      <summary>この勤務表の時間の数え方と根拠</summary>
      <p>
        {style.name}
        の数え方です。数字が合わないと思った時に、どの規則で数えたかを確かめられます。
      </p>
      <div className="table-scroll">
        <table>
          <caption>時間の数え方と根拠</caption>
          <thead>
            <tr>
              <th>時間</th>
              <th>数え方</th>
              <th>根拠</th>
            </tr>
          </thead>
          <tbody>
            {basis.map(({ item, rule, law, matrixIds }) => (
              <tr key={item}>
                <th scope="row">{item}</th>
                <td>{rule}</td>
                <td>
                  {law}
                  {matrixIds.length > 0 &&
                    `（法令と機能の対応表 ${matrixIds.join("、")}）`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
