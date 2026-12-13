import { RecordedFailure } from "./collection-store";

/**
 * まとめた書き込みを、途中で失敗したら書く前に戻すための記録。要件 K-09、受け入れ基準 AC-K03
 * 保存先は1件ずつしか書けないので、書く前の値を覚えておき、失敗したら逆の順に書き戻す
 * 書き戻しは書く前の値に戻すだけなので、容量が足りない時もふつうは通る。1つが通らなくても、残りは書き戻す
 */
export type UndoLog<K> = Readonly<{
  /** 書く前に呼ぶ。開いているまとまりのうち、まだ覚えていないものに、今の値を覚える */
  beforeWrite: (key: K) => void;
  /** work の中の書き込みを1つにまとめる。work が失敗したら、その間に書いたものを戻してから失敗を返す */
  run: <T>(work: () => T) => T;
}>;

export function createUndoLog<K, V>(
  current: (key: K) => V,
  restore: (key: K, value: V) => void,
): UndoLog<K> {
  // 時間のかかる処理（パスワードのハッシュ）の間に、ほかのまとまりが開くことがある
  const frames = new Set<Map<K, V>>();
  const rollback = (frame: ReadonlyMap<K, V>) => {
    [...frame].reverse().forEach(([key, value]) => {
      try {
        restore(key, value);
      } catch {
        // 書き戻せなかったキーがあっても、元の失敗を知らせることを優先する
      }
    });
  };
  const finish = (frame: Map<K, V>, error?: unknown) => {
    frames.delete(frame);
    if (error !== undefined && !(error instanceof RecordedFailure)) {
      rollback(frame);
    }
  };
  return {
    beforeWrite: (key) => {
      const missing = [...frames].filter((frame) => !frame.has(key));
      if (missing.length === 0) return;
      const value = current(key);
      missing.forEach((frame) => frame.set(key, value));
    },
    run: <T>(work: () => T): T => {
      const frame = new Map<K, V>();
      frames.add(frame);
      let result: T;
      try {
        result = work();
      } catch (error) {
        finish(frame, error ?? new Error(String(error)));
        throw error;
      }
      if (result instanceof Promise) {
        return result.then(
          (value: unknown) => {
            finish(frame);
            return value;
          },
          (error: unknown) => {
            finish(frame, error ?? new Error(String(error)));
            throw error;
          },
        ) as T;
      }
      finish(frame);
      return result;
    },
  };
}
