// IST times for the qualifier's admin fields: typed as DD-MM-YYYY and a
// 24-hour HH:MM, read back to people with AM/PM. India has no daylight
// saving, so a fixed +05:30 is exact all year.

const IST_MS = 330 * 60_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ist = (iso: string) => new Date(new Date(iso).getTime() + IST_MS);

/** An instant as the IST date "08-12-2026" and time "21:00". */
export function toIstParts(iso: string) {
  const d = ist(iso);
  return {
    date: `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

const DATE = /^(\d{2})-(\d{2})-(\d{4})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The typed date and time as an instant the API takes, or null when either
 *  is not a real DD-MM-YYYY date or HH:MM time. */
export function fromIstParts(date: string, time: string): string | null {
  const dm = DATE.exec(date);
  if (!dm || !TIME.test(time)) return null;
  const [, dd, mm, yyyy] = dm;
  // Date.UTC rolls 31-02 over into March: a rolled date is not a real one.
  const day = new Date(Date.UTC(+yyyy, +mm - 1, +dd));
  if (day.getUTCDate() !== +dd || day.getUTCMonth() !== +mm - 1) return null;
  return `${yyyy}-${mm}-${dd}T${time}:00+05:30`;
}

// The browser's calendar picker speaks "2026-12-08T21:00".
export const toPicker = (date: string, time: string) =>
  fromIstParts(date, time)?.slice(0, 16) ?? "";
export const fromPicker = (v: string) => ({
  date: `${v.slice(8, 10)}-${v.slice(5, 7)}-${v.slice(0, 4)}`,
  time: v.slice(11, 16),
});

// Dashes and the colon go in as you type: "08122026" reads "08-12-2026".
export function maskDate(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("-");
}
export function maskTime(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Tue 8 Dec, 9:00 PM": IST, for people. */
export function istLabel(iso: string) {
  const d = ist(iso);
  const h = d.getUTCHours();
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${h % 12 || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

/** A length of time, short: "2d 3h", "4h 30m", "45m". */
export function spanLabel(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${m}m`;
}

/** What is wrong with a window before it is saved. An error blocks the
 *  save; a warning only asks for a second look. */
export function windowProblem(
  startIso: string,
  endIso: string,
  now: number,
): { error?: string; warn?: string } {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (end <= start) return { error: "It closes before it opens." };
  if (end <= now) return { warn: "This window is already over." };
  if (end - start < 60 * 60_000)
    return { warn: `It is only ${spanLabel(end - start)} long.` };
  return {};
}
