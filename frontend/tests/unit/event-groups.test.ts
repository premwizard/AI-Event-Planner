import { describe, expect, it } from "vitest";
import { describeDue, groupEvents, nextAction } from "@/features/events/event-groups";
import { overviewItem, TODAY } from "../helpers/events";

describe("groupEvents", () => {
  it("puts events still to come before ones that are over", () => {
    const events = [
      overviewItem({ id: "over", event_date: "2026-12-12", needs_attention: true }),
      overviewItem({ id: "soon", event_date: "2027-01-02", needs_attention: true }),
      overviewItem({ id: "fine", event_date: "2027-02-12" }),
      overviewItem({ id: "later", event_date: "2027-04-17", needs_attention: true }),
    ];
    const { needsYou, onTrack } = groupEvents(events, TODAY);
    expect(needsYou.map(({ id }) => id)).toEqual(["soon", "later", "over"]);
    expect(onTrack.map(({ id }) => id)).toEqual(["fine"]);
  });

  it("shows an event once when it arrives on two pages", () => {
    const { onTrack } = groupEvents([overviewItem({ id: "a" }), overviewItem({ id: "a" })], TODAY);
    expect(onTrack).toHaveLength(1);
  });
});

describe("nextAction", () => {
  it("asks for the real costs once the day has passed", () => {
    const event = overviewItem({ id: "a", event_date: "2026-12-23", stage: "quoted" });
    expect(nextAction(event, TODAY).href).toBe("/events/a#complete");
  });

  it("leads to the price only while the client is waiting for one", () => {
    const waiting = overviewItem({ id: "a", stage: "quoted" });
    expect(nextAction(waiting, TODAY).href).toBe("/events/a/price");
    expect(nextAction({ ...waiting, latest_quote_total: "900.00" }, TODAY).href).toBe("/events/a");
    expect(nextAction({ ...waiting, stage: "inquiry" }, TODAY).href).toBe("/events/a");
  });

  it("does not treat an event today as over", () => {
    expect(nextAction(overviewItem({ id: "a", event_date: TODAY }), TODAY).href).toBe("/events/a");
  });
});

describe("describeDue", () => {
  it.each([
    ["2026-12-22", "2 days late", true],
    ["2026-12-23", "1 day late", true],
    [TODAY, "today", false],
    ["2026-12-25", "tomorrow", false],
    ["2027-01-09", "9 Jan", false],
    ["2027-12-01", "1 Dec 2027", false],
  ])("says %s as %s", (day, text, late) => {
    expect(describeDue(day, TODAY)).toEqual({ text, late });
  });
});
