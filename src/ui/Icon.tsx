// 画面の切り替えに添えるアイコン。24の格子に線の太さ1.75で描く。外から読み込まず、ここに持つ
// 決まりは docs/design/visual-guidelines.md の「アイコン」
import type { Tab } from "./tabs";

export type IconName = Tab | "more" | "close" | "notice";

/** 線で描く形。どれも 24×24 の中に収める */
const shapes: Readonly<Record<IconName, string>> = {
  punch: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
  timesheet: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3M13 14h3M8 17h3",
  request: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4",
  leave:
    "M12 3v2M12 19v2M3 12h2M19 12h2M6 6l1.5 1.5M16.5 16.5L18 18M6 18l1.5-1.5M16.5 7.5L18 6M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8",
  overtime: "M4 17a8 8 0 1 1 16 0M12 17l4-5M4 17h16",
  approval: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12l3 3l5-6",
  status:
    "M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.8 3 2.8 3 5.5",
  shifts: "M4 5h16v15H4zM4 10h16M10 10v10M15 10v10M8 3v3M16 3v3",
  closing: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3M12 14v3",
  audit: "M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12M14.5 14.5L20 20M7.5 10h5",
  employees: "M12 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8M4 21c0-4 3.6-7 8-7s8 3 8 7",
  company:
    "M5 21V5l7-2v18M12 8h7v13M8 8h1M8 12h1M8 16h1M15 12h1M15 16h1M3 21h18",
  workStyles: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  data: "M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3s-8-1.3-8-3s3.6-3 8-3M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  password: "M8 10a4 4 0 1 0 0 8a4 4 0 1 0 0-8M11 12l9-9M17 6l2 2M15 8l2 2",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  notice: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4",
  close: "M6 6l12 12M18 6L6 18",
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
