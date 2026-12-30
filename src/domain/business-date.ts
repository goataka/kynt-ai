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

const businessOffsetMs = 9 * 60 * 60 * 1000;
/** 日本に夏時間があったのは1951年まで。1952年からは、いつも UTC+9 */
const fixedOffsetFrom = Date.UTC(1952, 0, 1);
const fixedOffsetUntil = Date.UTC(9999, 0, 1);

/** YYYY-MM-DD の形の、日本での日付。人数分の打刻に使うので、時差が決まっている年は、時間のかかる Intl を通さない */
export function toBusinessDate(instant: string | Date) {
  const date = new Date(instant);
  const time = date.getTime();
  return time >= fixedOffsetFrom && time < fixedOffsetUntil
    ? new Date(time + businessOffsetMs)
        .toISOString()
        .slice(0, "YYYY-MM-DD".length)
    : dateFormat.format(date);
}

export function toBusinessTime(instant: string) {
  return timeFormat.format(new Date(instant));
}

/** 記録の時刻を、業務日付と時刻の「YYYY-MM-DD HH:mm」にする。画面と監査ログに ISO 8601 の値を出さない（D-060） */
export const instantText = (instant: string) =>
  `${toBusinessDate(instant)} ${toBusinessTime(instant)}`;

/**
 * 勤務の日の行に出す時刻。日をまたいだ打刻は「翌」を付けて、次の日の時刻と分かるようにする（新-54）
 * 勤務の日は始業した日（C-04）。退勤が0時を越えても、その行に「翌00:30」と出す
 */
export const timeOnWorkDate = (instant: string, workDate: string) =>
  toBusinessDate(instant) > workDate
    ? `翌${toBusinessTime(instant)}`
    : toBusinessTime(instant);

const businessOffset = "+09:00";

/** 画面で入力した日本の日時「YYYY-MM-DDTHH:mm」を ISO 8601 にする */
export function fromBusinessDateTime(localDateTime: string) {
  return new Date(`${localDateTime}:00${businessOffset}`).toISOString();
}

/** 「YYYY-MM-DD」の形で、暦にある日か */
/** 月の分の書き方（YYYY-MM）か。不具合 D-052 */
export function isMonthText(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/**
 * 打刻の時刻が、ISO 8601 の形（年-月-日T時:分、秒と時差は省ける）で、無い日付や時刻でないか。不具合 D-052
 * Date.parse は「2026-02-30」を3月2日と読み、「Dec 1 2026」も読むので、形を正規表現で、日付を isDateText で確かめる
 */
export function isInstantText(value: string) {
  const match =
    /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)?$/.exec(
      value,
    );
  return (
    match !== null &&
    isDateText(match[1] ?? "") &&
    !Number.isNaN(Date.parse(value))
  );
}

export function isDateText(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}
