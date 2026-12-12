const { parseDateOnly, getDayOfWeek, getDayRangeUtc, toLocalDateString } = require("../../src/utils/date");

const IST_OFFSET_MINUTES = 330;

describe("parseDateOnly", () => {
  test("accepts a real YYYY-MM-DD date", () => {
    expect(parseDateOnly("2026-12-14")).toEqual(new Date("2026-12-14T00:00:00Z"));
  });

  test("accepts 29 February in a leap year", () => {
    expect(parseDateOnly("2028-02-29")).not.toBeNull();
  });

  test.each([
    ["impossible day", "2026-02-30"],
    ["29 Feb in a non-leap year", "2026-02-29"],
    ["month 13", "2026-13-01"],
    ["wrong format", "14-12-2026"],
    ["missing zero padding", "2026-12-1"],
    ["date with time", "2026-12-14T10:00:00Z"],
    ["text", "tomorrow"],
  ])("rejects %s (%s)", (_label, value) => {
    expect(parseDateOnly(value)).toBeNull();
  });
});

describe("getDayOfWeek", () => {
  test.each([
    ["2026-12-14", "MONDAY"],
    ["2026-12-17", "THURSDAY"],
    ["2026-12-12", "SATURDAY"],
    ["2026-12-13", "SUNDAY"],
  ])("%s is a %s", (date, expected) => {
    expect(getDayOfWeek(date)).toBe(expected);
  });
});

describe("getDayRangeUtc", () => {
  test("an IST day starts at 18:30 UTC the previous day", () => {
    const { start, end } = getDayRangeUtc("2026-12-14", IST_OFFSET_MINUTES);
    expect(start.toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-12-14T18:30:00.000Z");
  });

  test("1 AM IST belongs to that IST date even though it is the previous UTC date", () => {
    const { start, end } = getDayRangeUtc("2026-12-14", IST_OFFSET_MINUTES);
    const oneAmIst = new Date("2026-12-13T19:30:00Z"); // 14 Dec 01:00 IST
    expect(oneAmIst >= start && oneAmIst < end).toBe(true);
  });

  test("with offset 0 the range is plain UTC midnight to midnight", () => {
    const { start, end } = getDayRangeUtc("2026-12-14", 0);
    expect(start.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });
});

describe("toLocalDateString", () => {
  test.each([
    ["2026-12-14T03:30:00Z", "2026-12-14"], // 09:00 IST
    ["2026-12-13T18:29:59Z", "2026-12-13"], // 23:59:59 IST, still the 13th
    ["2026-12-13T18:30:00Z", "2026-12-14"], // 00:00 IST, the 14th starts
    ["2026-12-13T20:00:00Z", "2026-12-14"], // 01:30 IST: UTC says 13th, India says 14th
  ])("%s is %s in IST", (instant, expected) => {
    expect(toLocalDateString(new Date(instant), IST_OFFSET_MINUTES)).toBe(expected);
  });
});
