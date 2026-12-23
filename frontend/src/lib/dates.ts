/**
 * Event dates are days on a calendar, not moments in time. They are kept as year, month and day,
 * because `new Date("2027-04-17")` is 16 April for anyone west of London.
 */

export interface Day {
  year: number;
  month: number;
  day: number;
}

export type DayStyle = "short" | "weekday" | "full";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MS_PER_DAY = 86_400_000;

/** Reads "2027-04-17". Throws a RangeError for anything that is not a real day. */
export function parseDay(iso: string): Day {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) throw new RangeError(`Not a day: ${iso}`);
  const day = { year: Number(parts[1]), month: Number(parts[2]), day: Number(parts[3]) };
  // Impossible days such as 30 February roll over to another day, so they do not match.
  if (new Date(dayNumber(day) * MS_PER_DAY).toISOString().slice(0, 10) !== iso) {
    throw new RangeError(`Not a day: ${iso}`);
  }
  return day;
}

/** short: "17 Apr". weekday: "Saturday 17 April". full: "17 April 2027". */
export function formatDay(iso: string, style: DayStyle = "short"): string {
  const day = parseDay(iso);
  const month = MONTHS[day.month - 1] ?? "";
  if (style === "short") return `${day.day} ${month.slice(0, 3)}`;
  if (style === "full") return `${day.day} ${month} ${day.year}`;
  // Day zero, 1 January 1970, was a Thursday. The extra 7 keeps earlier days positive.
  const weekday = WEEKDAYS[((dayNumber(day) + 4) % 7 + 7) % 7];
  return `${weekday} ${day.day} ${month}`;
}

/** Whole days from today: 0 is today, negative is past. */
export function daysUntil(iso: string, today: string): number {
  return dayNumber(parseDay(iso)) - dayNumber(parseDay(today));
}

/** Today on the planner's own calendar, in the form the API uses. */
export function todayIso(): string {
  return dayOnCalendar(new Date());
}

/** The planner's own calendar day of a moment, such as when a quote was saved. */
export function dayOfMoment(timestamp: string): string {
  return dayOnCalendar(new Date(timestamp));
}

function dayOnCalendar(moment: Date): string {
  const month = String(moment.getMonth() + 1).padStart(2, "0");
  const day = String(moment.getDate()).padStart(2, "0");
  return `${moment.getFullYear()}-${month}-${day}`;
}

// Date.UTC is used only to count days: every UTC day has 24 hours, while a local day
// can have 23 or 25. No time zone is applied, as year, month and day go in as they are.
function dayNumber({ year, month, day }: Day): number {
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}
