import { useCallback, useSyncExternalStore } from "react";

const mediaOf = (query: string) =>
  typeof window.matchMedia === "function"
    ? window.matchMedia(query)
    : undefined;

/**
 * 画面の幅などの条件に当てはまるか。見た目だけでなく、置く場所そのものを変える時に使う
 * 見た目だけで足りる時は、styles.css の @media で分ける
 */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = mediaOf(query);
      media?.addEventListener("change", onChange);
      return () => media?.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => mediaOf(query)?.matches ?? false,
  );
}
