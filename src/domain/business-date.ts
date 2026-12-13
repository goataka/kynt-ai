/** 国内だけで使うため、日付の区切りは日本の時刻で決める */
const businessTimeZone = "Asia/Tokyo";

const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: businessTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: businessTimeZone,
  hour: "2-digit",
  minute: "2-digit",
});

/** YYYY-MM-DD の形の、日本での日付 */
export function toBusinessDate(instant: string | Date) {
  return dateFormat.format(new Date(instant));
}

export function toBusinessTime(instant: string) {
  return timeFormat.format(new Date(instant));
}
