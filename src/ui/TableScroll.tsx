import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * 横に動かせる表の枠。列の多い表は、見出しと氏名を折り返さずに横へはみ出すので、
 * はみ出す時だけ、キーボードで枠に移り、矢印キーで横に動かせるようにする（WCAG 2.1.1、AC-K13）。
 * はみ出さない時は Tab の止まり先にしない。
 * 右にまだ列がある間は、枠の上に重ねた帯で右の端を濃くし、横に動くと分かるようにする。
 * 帯は枠の背景ではなく上に重ねるので、行の色に隠れない。右の端まで動かしたら消す（AC-K58）
 */
export function TableScroll({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [moreRight, setMoreRight] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const hidden = element.scrollWidth - element.clientWidth;
      setOverflows(hidden > 0);
      // 端まで動かした時の小数の誤差は、動かし切ったとみなす
      setMoreRight(hidden - element.scrollLeft > 1);
    };
    measure();
    element.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => {
        element.removeEventListener("scroll", measure);
        window.removeEventListener("resize", measure);
      };
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => {
      element.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      className="table-scroll-wrap"
      data-more-right={moreRight ? "" : undefined}
    >
      <div
        ref={ref}
        className="table-scroll"
        role="region"
        aria-label={label}
        tabIndex={overflows ? 0 : undefined}
      >
        {children}
      </div>
    </div>
  );
}
