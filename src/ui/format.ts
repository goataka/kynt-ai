const minutesPerHour = 60;

/** 分を「8:05」の形にする */
export function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / minutesPerHour);
  const rest = String(minutes % minutesPerHour).padStart(2, "0");
  return `${hours}:${rest}`;
}
