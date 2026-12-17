import type { ReactNode } from "react";

/**
 * 横に動かせる表の枠。列の多い表は、見出しと氏名を折り返さずに横へはみ出すので、
 * キーボードで枠に移り、矢印キーで横に動かせるようにする（WCAG 2.1.1、AC-K13）
 */
export function TableScroll({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
