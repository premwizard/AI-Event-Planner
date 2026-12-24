import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, headerRules } from "@/lib/security-headers";

const env = {
  NEXT_PUBLIC_API_URL: "https://api.example/v1",
};
const rule = (policy: string, name: string) =>
  policy.split("; ").find((part) => part.startsWith(`${name} `));

describe("contentSecurityPolicy", () => {
  it("lets pages talk only to this app and the API", () => {
    const policy = contentSecurityPolicy(env, false);
    expect(rule(policy, "connect-src")).toBe("connect-src 'self' https://api.example");
    expect(rule(policy, "script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(rule(policy, "object-src")).toBe("object-src 'none'");
    expect(rule(policy, "base-uri")).toBe("base-uri 'none'");
    expect(rule(policy, "frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("allows eval and live reload only while developing", () => {
    const policy = contentSecurityPolicy(env, true);
    expect(rule(policy, "script-src")).toContain("'unsafe-eval'");
    expect(rule(policy, "connect-src")).toContain("ws://localhost:*");
  });

  it("still works before the settings are filled in", () => {
    expect(rule(contentSecurityPolicy({}, false), "connect-src")).toBe("connect-src 'self'");
  });
});

describe("headerRules", () => {
  const hsts = (development: boolean) =>
    headerRules(env, development).filter(({ headers }) =>
      headers.some(({ key }) => key === "Strict-Transport-Security"),
    );

  it("asks for https only in production, and only on pages that came over https", () => {
    expect(hsts(true)).toEqual([]);
    expect(hsts(false)).toHaveLength(1);
    expect(hsts(false)[0]).toMatchObject({
      has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
    });
  });
});
