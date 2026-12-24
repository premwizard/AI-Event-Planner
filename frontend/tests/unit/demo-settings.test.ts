// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkDatabaseUrl, readDemoSettings } from "../../scripts/demo/settings.mjs";

describe("the demo database", () => {
  it.each(["postgresql:///event_planner_demo", "postgresql://me@localhost:5432/event_planner_demo"])(
    "accepts %s",
    (address) => expect(checkDatabaseUrl(address)).toBe(address),
  );

  it.each([
    "postgresql:///event_planner",
    "postgresql://db.example/event_planner_demo",
    "postgresql:///event_planner_demo?dbname=event_planner",
    "event_planner_demo",
  ])("refuses %s", (address) => {
    expect(() => checkDatabaseUrl(address)).toThrow(/event_planner_demo/);
  });

  it("refuses ports that clash", () => {
    const clash = { DEMO_WEB_PORT: "4000", DEMO_API_PORT: "4000" };
    expect(() => readDemoSettings(clash as never)).toThrow(/differ/);
  });
});
