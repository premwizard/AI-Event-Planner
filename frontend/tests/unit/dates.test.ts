import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { daysUntil, formatDay, parseDay, todayIso } from "@/lib/dates";

const originalZone = process.env.TZ;

// Zones on both sides of UTC, and one whose clocks skip midnight itself in spring.
describe.each(["Pacific/Honolulu", "America/New_York", "UTC", "Africa/Cairo", "Pacific/Kiritimati"])(
  "days in %s",
  (zone) => {
    beforeEach(() => {
      process.env.TZ = zone;
    });
    afterEach(() => {
      process.env.TZ = originalZone;
    });

    it("never moves an event to the day before or after", () => {
      expect(parseDay("2027-04-17")).toEqual({ year: 2027, month: 4, day: 17 });
      expect(formatDay("2027-04-17")).toBe("17 Apr");
      expect(formatDay("2027-04-17", "weekday")).toBe("Saturday 17 April");
      expect(formatDay("2027-04-17", "full")).toBe("17 April 2027");
    });

    it("counts whole days, even across a clock change", () => {
      expect(daysUntil("2027-04-17", "2026-12-24")).toBe(114);
      expect(daysUntil("2026-12-24", "2026-12-24")).toBe(0);
      expect(daysUntil("2026-12-22", "2026-12-24")).toBe(-2);
      expect(daysUntil("2028-03-01", "2028-02-28")).toBe(2);
    });
  },
);

describe("parseDay", () => {
  it.each(["2027-02-29", "2027-13-01", "2027-4-17", "17/04/2027", "2027-04-17T00:00:00Z", ""])(
    "refuses %j",
    (text) => {
      expect(() => parseDay(text)).toThrow(RangeError);
    },
  );
});

describe("todayIso", () => {
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalZone;
  });

  it("is the day on the planner's own calendar", () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T03:00:00Z") });
    process.env.TZ = "America/New_York";
    expect(todayIso()).toBe("2026-12-23");
    process.env.TZ = "Asia/Kolkata";
    expect(todayIso()).toBe("2026-12-24");
  });
});
