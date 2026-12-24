import { describe, expect, it } from "vitest";
import { readSettings } from "@/lib/settings";

const apiUrl = (value?: string) => readSettings({ NEXT_PUBLIC_API_URL: value }).apiUrl;

describe("readSettings", () => {
  it("returns the address without a trailing slash", () => {
    expect(apiUrl(" http://localhost:8000/ ")).toBe("http://localhost:8000");
  });

  it.each([undefined, " ", "localhost:8000", "/api", "ftp://files.example", "http://u:p@api.example"])(
    "treats %s as not connected instead of failing",
    (value) => expect(apiUrl(value)).toBeNull(),
  );
});
