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

const businessOffset = "+09:00";

/** 画面で入力した日本の日時「YYYY-MM-DDTHH:mm」を ISO 8601 にする */
export function fromBusinessDateTime(localDateTime: string) {
  return new Date(`${localDateTime}:00${businessOffset}`).toISOString();
}

/** 「YYYY-MM-DD」の形で、暦にある日か */
export function isDateText(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}
