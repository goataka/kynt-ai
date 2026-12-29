import { LongHint } from "./LongHint";
import { outOfScopeItemOf, outOfScopeItems } from "../domain/out-of-scope";

/** その画面に関わる、まだ対応していない法令の項目。法令の対応表で「後に回す」としたもの */
export function OutOfScopeNote({ id }: Readonly<{ id: string }>) {
  const item = outOfScopeItemOf(id);
  // 長い説明は、対応していないことが分かる一文だけ出し、残りはたたむ（AC-K82）
  if (item.short !== undefined)
    return (
      <LongHint summary={`範囲の外（${item.law}）：${item.short}`}>
        {item.text}
      </LongHint>
    );
  return (
    <p className="hint">
      範囲の外（{item.law}）：{item.text}
    </p>
  );
}

/** まだ対応していない法令の項目の一覧 */
export function OutOfScopeList() {
  return (
    <details>
      <summary>まだ対応していない法令の項目</summary>
      <ul aria-label="まだ対応していない法令の項目">
        {outOfScopeItems.map((item) => (
          <li key={item.id}>
            {item.law}：{item.text}
          </li>
        ))}
      </ul>
    </details>
  );
}
