import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * 横に動かせる表の枠。列の多い表は、見出しと氏名を折り返さずに横へはみ出すので、
 * はみ出す時だけ、キーボードで枠に移り、矢印キーで横に動かせるようにする（WCAG 2.1.1、AC-K13）。
 * はみ出さない時は Tab の止まり先にしない。はみ出す時は、右の端を濃くして、横に動くと分かるようにする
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

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setOverflows(element.scrollWidth > element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className="table-scroll"
      role="region"
      aria-label={label}
      tabIndex={overflows ? 0 : undefined}
      data-overflows={overflows ? "" : undefined}
    >
      {children}
    </div>
  );
}
