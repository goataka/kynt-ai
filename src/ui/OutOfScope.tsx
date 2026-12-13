import { outOfScopeItemOf, outOfScopeItems } from "../domain/out-of-scope";

/** その画面に関わる、実証版の範囲の外の法令の項目。法令の対応表で「後に回す」としたもの */
export function OutOfScopeNote({ id }: Readonly<{ id: string }>) {
  const item = outOfScopeItemOf(id);
  return (
    <p className="hint">
      範囲の外（{item.law}）：{item.text}
    </p>
  );
}

/** 実証版の範囲の外の法令の項目の一覧 */
export function OutOfScopeList() {
  return (
    <details>
      <summary>実証版の範囲の外の法令の項目</summary>
      <ul aria-label="実証版の範囲の外の法令の項目">
        {outOfScopeItems.map((item) => (
          <li key={item.id}>
            {item.law}：{item.text}
          </li>
        ))}
      </ul>
    </details>
  );
}
