import { describe, expect, it } from "vitest";
import { axisPosition, monthLines, monthMarks, runUp } from "@/lib/run-up";

describe("the axis every event shares", () => {
  it("runs from 14 days back to 172 ahead", () => {
    expect(axisPosition(-14)).toBe(0);
    expect(axisPosition(172)).toBe(100);
    expect(axisPosition(0)).toBeCloseTo(7.53, 2);
  });

  it("marks each month that starts on the axis, across a new year", () => {
    expect(monthMarks("2026-12-24")).toEqual([
      { name: "Jan", daysAhead: 8 },
      { name: "Feb", daysAhead: 39 },
      { name: "Mar", daysAhead: 67 },
      { name: "Apr", daysAhead: 98 },
      { name: "May", daysAhead: 128 },
      { name: "Jun", daysAhead: 159 },
    ]);
  });
});

describe("one event on the axis", () => {
  const today = "2026-12-24";

  it("tells apart a day that is over, on the axis and beyond it", () => {
    expect(runUp("2026-12-23", [], today).when).toBe("past");
    expect(runUp(today, [], today)).toMatchObject({ when: "ahead", daysAhead: 0 });
    expect(runUp("2026-12-25", [], today)).toMatchObject({ when: "ahead", daysAhead: 1 });
    expect(runUp("2027-06-14", [], today).when).toBe("ahead");
    expect(runUp("2027-06-15", [], today).when).toBe("beyond");
  });

  it("names the year only where the axis cannot show it", () => {
    expect(runUp("2027-04-17", [], today).showYear).toBe(false);
    expect(runUp("2027-11-14", [], today).showYear).toBe(true);
    expect(runUp("2025-12-20", [], today).showYear).toBe(true);
    expect(runUp("2026-12-01", [], today).showYear).toBe(false);
  });

  it("marks late tasks, keeps very old ones at the edge and drops ones beyond the axis", () => {
    const days = ["2026-06-01", "2026-10-01", "2026-12-22", today, "2027-01-05", "2028-01-01"];
    expect(runUp("2027-04-17", days, today).tasks).toEqual([
      { position: 0, late: true },
      { position: axisPosition(-2), late: true },
      { position: axisPosition(0), late: false },
      { position: axisPosition(12), late: false },
    ]);
  });

  it("draws no tasks for an event that is over", () => {
    expect(runUp("2026-12-12", ["2026-12-01"], today).tasks).toEqual([]);
  });

  it("draws a line for every month", () => {
    expect(monthLines(today).match(/calc/g)).toHaveLength(6 * 2);
  });
});
