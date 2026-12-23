import { describe, expect, it } from "vitest";
import { readSettings, SettingsError } from "@/lib/settings";

const complete = {
  NEXT_PUBLIC_API_URL: "http://localhost:8000",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.example",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-key",
};

describe("readSettings", () => {
  it("returns the settings, without trailing slashes on addresses", () => {
    expect(readSettings({ ...complete, NEXT_PUBLIC_API_URL: "http://localhost:8000/" })).toEqual({
      apiUrl: "http://localhost:8000",
      supabaseUrl: "https://project.example",
      supabaseAnonKey: "public-key",
    });
  });

  it("names every missing setting at once", () => {
    const read = () => readSettings({ NEXT_PUBLIC_API_URL: " " });
    expect(read).toThrow(SettingsError);
    expect(read).toThrow(
      /NEXT_PUBLIC_API_URL.*NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY/,
    );
  });

  const serviceRole = `x.${btoa(JSON.stringify({ role: "service_role" }))}.x`;
  it.each(["sb_secret_abc123", serviceRole])("refuses a secret key without repeating it", (key) => {
    const read = () => readSettings({ ...complete, NEXT_PUBLIC_SUPABASE_ANON_KEY: key });
    expect(read).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY is a secret key/);
    expect(read).not.toThrow(key);
  });

  it("accepts both kinds of public key", () => {
    const anon = `x.${btoa(JSON.stringify({ role: "anon" }))}.x`;
    for (const key of [anon, "sb_publishable_abc123"]) {
      const settings = readSettings({ ...complete, NEXT_PUBLIC_SUPABASE_ANON_KEY: key });
      expect(settings.supabaseAnonKey).toBe(key);
    }
  });

  it.each(["localhost:8000", "/api", "ftp://files.example", "http://user:pw@api.example"])(
    "refuses %s as an address",
    (address) => {
      const read = () => readSettings({ ...complete, NEXT_PUBLIC_API_URL: address });
      expect(read).toThrow(/NEXT_PUBLIC_API_URL/);
    },
  );
});
