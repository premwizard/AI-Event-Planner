import { describe, expect, it } from "vitest";
import { HOME_PATH, safeReturnPath, setupPath, signInPath } from "@/lib/return-path";

describe("safeReturnPath", () => {
  it.each(["/events", "/events/42/price?tab=music#music", "/settings", "/setup?next=%2Fevents"])(
    "keeps %s",
    (path) => {
      expect(safeReturnPath(path)).toBe(path);
    },
  );

  it.each([
    undefined,
    null,
    "",
    "events",
    "https://evil.example/events",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/.//evil.example",
    "/events/..//evil.example",
    "javascript:alert(1)",
  ])("sends %j home", (path) => {
    expect(safeReturnPath(path)).toBe(HOME_PATH);
  });

  it("never returns to sign-in, which would loop", () => {
    expect(safeReturnPath("/sign-in?next=/events")).toBe(HOME_PATH);
  });

  it("uses only the first value when an address repeats next", () => {
    expect(safeReturnPath(["/settings", "//evil.example"])).toBe("/settings");
  });
});

describe("paths that carry the way back", () => {
  it("escapes the page the planner was on", () => {
    expect(signInPath("/events/42/price?a=1&b=2")).toBe(
      "/sign-in?next=%2Fevents%2F42%2Fprice%3Fa%3D1%26b%3D2",
    );
    expect(signInPath("/settings", { expired: true })).toBe(
      "/sign-in?next=%2Fsettings&expired=1",
    );
  });

  it("leaves out the default page", () => {
    expect(signInPath("/events")).toBe("/sign-in");
    expect(setupPath("/events")).toBe("/setup");
    expect(setupPath("//evil.example")).toBe("/setup");
  });
});
