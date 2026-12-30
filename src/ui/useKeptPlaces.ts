import { useEffect, useRef, useState } from "react";

type Finished = Readonly<{ text: string; height: number }>;

/**
 * 1件ずつ判断する一覧で、済んだ1件の場所を、そのままの高さで残す
 * 場所を詰めると、押した所に次の人のボタンが来て、続けて押した時に別の人の分まで判断してしまう（#669 のレビュー、AC-D34、AC-K104）
 * 残した場所には、だれのどれをどうしたかを出す。押した所で済んだことが分かる
 */
export function useKeptPlaces(current: readonly string[]) {
  const [kept, setKept] = useState<
    Readonly<{
      order: readonly string[];
      finished: Readonly<Record<string, Finished>>;
      latest?: string;
    }>
  >({ order: [], finished: {} });
  const elements = useRef(new Map<string, HTMLElement>());
  const { order, finished, latest } = kept;
  // 残っているものと済んだものを、前に出した順のまま並べる。新しく来たものは後ろに足す
  const places = [
    ...order.filter((id) => current.includes(id) || id in finished),
    ...current.filter((id) => !order.includes(id)),
  ].map((id) => ({
    id,
    // 済んだ後に同じものがもう一度判断を待つ時は、待っている方を出す
    finished: current.includes(id) ? undefined : finished[id],
  }));
  useEffect(() => {
    if (latest !== undefined)
      // 文が画面の外なら、見える所まで送る。送っても、押した所は済んだカードの中のまま
      elements.current
        .get(latest)
        ?.firstElementChild?.scrollIntoView?.({ block: "nearest" });
  }, [latest]);
  return {
    places,
    /** 最後に済んだもの */
    latest,
    kept: places.some((place) => place.finished !== undefined),
    refOf: (id: string) => (element: HTMLElement | null) => {
      if (element) elements.current.set(id, element);
      else elements.current.delete(id);
    },
    finish: (id: string, text: string) => {
      const height =
        elements.current.get(id)?.getBoundingClientRect().height ?? 0;
      setKept({
        order: places.map((place) => place.id),
        finished: { ...finished, [id]: { text, height } },
        latest: id,
      });
    },
    clear: () => setKept({ order: [], finished: {} }),
  };
}
