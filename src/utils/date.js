// Calendar-date helpers. A "date" here is a plain YYYY-MM-DD string with no time.
// All arithmetic uses UTC methods so the result never depends on the server's
// own timezone.

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

// Index matches Date#getUTCDay(): 0 = Sunday ... 6 = Saturday.
// Values match the DayOfWeek enum in schema.prisma.
const DAY_OF_WEEK = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

/**
 * Parses "YYYY-MM-DD" into a Date at 00:00 UTC on that day.
 * Returns null for wrong formats AND impossible dates like 2026-02-30
 * (JavaScript would silently roll those over to March 2nd).
 */
function parseDateOnly(value) {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return null;

  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day)); // months are 0-based

  const isRealDate =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isRealDate ? date : null;
}

/** "2026-12-14" -> "MONDAY". Expects a string that parseDateOnly accepts. */
function getDayOfWeek(dateString) {
  return DAY_OF_WEEK[parseDateOnly(dateString).getUTCDay()];
}

/**
 * The exact UTC instants at which a local calendar day starts and ends.
 * Example for IST (offset +330 minutes) and "2026-12-14":
 *   start = 2026-12-13T18:30:00Z, end = 2026-12-14T18:30:00Z
 * Use as: start <= timestamp < end.
 */
function getDayRangeUtc(dateString, utcOffsetMinutes) {
  const midnightUtc = parseDateOnly(dateString).getTime();
  const start = new Date(midnightUtc - utcOffsetMinutes * MS_PER_MINUTE);
  const end = new Date(start.getTime() + MS_PER_DAY);
  return { start, end };
}

/**
 * The local calendar date ("YYYY-MM-DD") of an instant, for a UTC offset.
 * Example: 2026-12-13T20:00:00Z with IST (+330) -> "2026-12-14" (01:30 IST).
 * Shift the instant by the offset, then read its UTC date parts.
 */
function toLocalDateString(instant, utcOffsetMinutes) {
  const shifted = new Date(instant.getTime() + utcOffsetMinutes * MS_PER_MINUTE);
  return shifted.toISOString().slice(0, 10);
}

module.exports = { DAY_OF_WEEK, parseDateOnly, getDayOfWeek, getDayRangeUtc, toLocalDateString };
