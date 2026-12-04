export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday … 6 = Saturday
  dateKey: string; // YYYY-MM-DD
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of `date` in an IANA timezone. */
export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour % 24,
    minute: +p.minute,
    weekday: WEEKDAYS.indexOf(p.weekday),
    dateKey: `${p.year}-${p.month}-${p.day}`,
  };
}

export const dateKeyIn = (timeZone: string, date = new Date()) => zonedParts(date, timeZone).dateKey;

/** Monday–Friday, startHour:00 ≤ local time < endHour:00 in the given timezone. */
export function isWithinSendWindow(date: Date, timeZone: string, startHour = 9, endHour = 17): boolean {
  const p = zonedParts(date, timeZone);
  return p.weekday >= 1 && p.weekday <= 5 && p.hour >= startHour && p.hour < endHour;
}

/** Earliest moment ≥ `from` that is inside the send window (5-minute resolution). */
export function nextWindowStart(from: Date, timeZone: string, startHour = 9, endHour = 17): Date {
  const step = 5 * 60_000;
  let t = new Date(Math.ceil(from.getTime() / step) * step);
  for (let i = 0; i < (8 * 24 * 60) / 5; i++) {
    if (isWithinSendWindow(t, timeZone, startHour, endHour)) return t;
    t = new Date(t.getTime() + step);
  }
  return t;
}

/** End of the send window on the local day that contains `at` (which must be inside the window). */
export function windowEnd(at: Date, timeZone: string, endHour = 17): Date {
  const p = zonedParts(at, timeZone);
  const minutesLeft = (endHour - p.hour) * 60 - p.minute;
  return new Date(at.getTime() + minutesLeft * 60_000);
}

/** Adds N business days (Mon–Fri), judged in the given timezone. */
export function addBusinessDays(from: Date, days: number, timeZone = 'UTC'): Date {
  let t = new Date(from);
  let added = 0;
  while (added < days) {
    t = new Date(t.getTime() + 864e5);
    const wd = zonedParts(t, timeZone).weekday;
    if (wd >= 1 && wd <= 5) added++;
  }
  return t;
}

/** UTC instant of local midnight (start of day) in a timezone, for "today" queries. */
export function startOfDayIn(timeZone: string, date = new Date()): Date {
  const p = zonedParts(date, timeZone);
  return new Date(date.getTime() - (p.hour * 60 + p.minute) * 60_000 - (date.getTime() % 60_000));
}
