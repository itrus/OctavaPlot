// Dates and elapsed times in the X column of a Prism XY table, read from the text Prism kept. All dates are UTC: a date has no time zone.

export const MS_PER_DAY = 86400000;
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ms since the epoch for a UTC date, or null when the parts aren't a real date. */
function utcMs(
  year: number,
  month: number,
  day: number,
  hours = 0,
  minutes = 0,
  seconds = 0,
  ms = 0,
): number | null {
  // setUTCFullYear, not Date.UTC alone: Date.UTC reads a year from 0 to 99 as 1900 to 1999.
  const d = new Date(Date.UTC(2000, month, day, hours, minutes, seconds, ms));
  d.setUTCFullYear(year, month, day);
  const t = d.getTime();
  return d.getUTCFullYear() === year &&
    d.getUTCMonth() === month &&
    d.getUTCDate() === day &&
    d.getUTCHours() === hours &&
    d.getUTCMinutes() === minutes &&
    d.getUTCSeconds() === seconds
    ? t
    : null;
}

function monthFromName(name: string): number | null {
  const idx = MONTH_ABBR.findIndex((m) => m.toLowerCase() === name.slice(0, 3).toLowerCase());
  return idx === -1 ? null : idx;
}

/** A two-digit year reads the way spreadsheets read one: 00–69 is 2000s, 70–99 is 1900s. */
function fullYear(year: number): number {
  if (year < 100) return year <= 69 ? 2000 + year : 1900 + year;
  return year;
}

/**
 * Read one free-form date cell as ms since the epoch (UTC), or null when it
 * can't be read. Shapes: ISO ("2024-01-16", with an optional time and an
 * optional offset, which is ignored — a date has no timezone; the fraction of
 * a second is kept to the millisecond), a bare year ("2024" = Jan 1), month
 * names ("16-Jan-2004", "16 Jan 2004", "Sep 6, 2024", "6 Sep 2024"), and
 * slashes ("03/04/2024" — month-first; a first component over 12 is the day).
 * A time after the date contributes its hours/minutes/seconds. Impossible
 * dates (2024-13-40, 31/02/2024) are null.
 */
export function parseDateCell(text: string | null): number | null {
  if (text === null) return null;
  const s = text.trim();
  if (s === "") return null;
  // ISO date, with an optional time and offset ("2024-01-16", "2024-01-16T09:30").
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (m) {
    return utcMs(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      m[4] === undefined ? 0 : Number(m[4]),
      m[5] === undefined ? 0 : Number(m[5]),
      m[6] === undefined ? 0 : Number(m[6]),
      m[7] === undefined ? 0 : Number(m[7].slice(0, 3).padEnd(3, "0")),
    );
  }
  // A bare year is Jan 1 of that year.
  if (/^\d{4}$/.test(s)) return utcMs(Number(s), 0, 1);
  // Day + month name + year ("16-Jan-2004", "16 Jan 2004").
  m = /^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{4})$/.exec(s);
  if (m) {
    const month = monthFromName(m[2]);
    if (month === null) return null;
    return utcMs(Number(m[3]), month, Number(m[1]));
  }
  // Month name + day + year ("Sep 6, 2024", "September 6 2024").
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(s);
  if (m) {
    const month = monthFromName(m[1]);
    if (month === null) return null;
    return utcMs(Number(m[3]), month, Number(m[2]));
  }
  // Slashes ("03/04/2024"): day-first when the preference says so, and a
  // first component over 12 is always the day, either way.
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = fullYear(Number(m[3]));
    const day = a > 12 ? a : b;
    const month = a > 12 ? b : a;
    return utcMs(year, month - 1, day);
  }
  return null;
}

/**
 * Read one free-form elapsed-time cell as seconds, or null when it can't be
 * read. Shapes: "h:mm:ss" (hours unbounded, minutes/seconds under 60),
 * "m:ss" (a stopwatch reading), a fractional second on either, and a plain
 * number, which is already seconds. Negative times don't exist here.
 */
export function parseElapsedCell(text: string | null): number | null {
  if (text === null) return null;
  const s = text.trim();
  if (s === "") return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  let m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s);
  if (m) {
    const minutes = Number(m[2]);
    const seconds = Number(m[3]);
    if (minutes >= 60 || seconds >= 60) return null;
    return Number(m[1]) * 3600 + minutes * 60 + seconds;
  }
  m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(s);
  if (m) {
    const seconds = Number(m[2]);
    if (seconds >= 60) return null;
    return Number(m[1]) * 60 + seconds;
  }
  return null;
}
