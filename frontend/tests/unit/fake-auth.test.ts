// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { createPublicKey, verify } from "node:crypto";
import { get } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDatabaseUrl, readDemoSettings } from "../../scripts/demo/settings.mjs";
import { PUBLIC_KEY, startFakeAuth } from "../fake-auth/server.mjs";

const env = {} as NodeJS.ProcessEnv;
const redirectTo = "http://localhost:3100/new-password";
let login: Awaited<ReturnType<typeof startFakeAuth>>;

beforeAll(async () => {
  login = await startFakeAuth({ env });
});
afterAll(() => login.close());

const connect = () =>
  createClient(login.url, PUBLIC_KEY, { auth: { persistSession: false, autoRefreshToken: false } }).auth;
const part = (token: string, index: number) =>
  JSON.parse(Buffer.from(token.split(".")[index]!, "base64url").toString());

async function mailLink(email: string): Promise<string> {
  const reply = await fetch(`${login.url}/test/mail?email=${email}`);
  const { mail } = (await reply.json()) as { mail: { link: string }[] };
  return mail.at(-1)!.link;
}

describe("tokens", () => {
  it("carry the claims the API checks, signed with the published key", async () => {
    const { data } = await connect().signUp({ email: "ana@demo.test", password: "secret-1" });
    const token = data.session!.access_token;
    const now = Date.now() / 1000;
    expect(part(token, 1)).toMatchObject({
      iss: `${login.url}/auth/v1`,
      aud: "authenticated",
      sub: data.user!.id,
    });
    expect(part(token, 1).exp).toBeGreaterThan(now + 3500);
    expect(data.user!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

    const { keys } = await (await fetch(`${login.url}/auth/v1/.well-known/jwks.json`)).json();
    expect(part(token, 0)).toMatchObject({ alg: "ES256", kid: keys[0].kid });
    expect(keys[0]).not.toHaveProperty("d");
    const [header, claims, signature] = token.split(".");
    const key = createPublicKey({ key: keys[0], format: "jwk" });
    const signed = Buffer.from(`${header}.${claims}`);
    const options = { key, dsaEncoding: "ieee-p1363" as const };
    expect(verify("sha256", signed, options, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it("are refused once changed", async () => {
    const { data } = await connect().signUp({ email: "changed@demo.test", password: "secret-1" });
    const [header, , signature] = data.session!.access_token.split(".");
    const claims = Buffer.from(JSON.stringify({ sub: "x", exp: 9e9 })).toString("base64url");
    const { error } = await connect().getUser(`${header}.${claims}.${signature}`);
    expect(error).toMatchObject({ status: 403, code: "bad_jwt" });
  });
});

describe("signing in", () => {
  it("refuses a wrong password and an address that is taken", async () => {
    const auth = connect();
    await auth.signUp({ email: "ben@demo.test", password: "secret-1" });
    const wrong = await auth.signInWithPassword({ email: "ben@demo.test", password: "nope" });
    expect(wrong.error).toMatchObject({ code: "invalid_credentials" });
    const again = await auth.signUp({ email: "ben@demo.test", password: "secret-1" });
    expect(again.error).toMatchObject({ code: "user_already_exists" });
  });

  it("renews a session once per refresh token, and not after signing out", async () => {
    const auth = connect();
    const { data } = await auth.signUp({ email: "cara@demo.test", password: "secret-1" });
    const old = { refresh_token: data.session!.refresh_token };
    const renewed = await auth.refreshSession(old);
    expect(renewed.data.session).not.toBeNull();
    expect((await connect().refreshSession(old)).error).toMatchObject({
      code: "refresh_token_not_found",
    });
    await auth.signOut({ scope: "local" });
    const last = { refresh_token: renewed.data.session!.refresh_token };
    expect((await connect().refreshSession(last)).error).not.toBeNull();
  });

  it("waits for confirmation when the address asks for it", async () => {
    const auth = connect();
    const account = { email: "confirm-dev@demo.test", password: "secret-1" };
    const { data } = await auth.signUp({ ...account, options: { emailRedirectTo: redirectTo } });
    expect(data.session).toBeNull();
    expect((await auth.signInWithPassword(account)).error).toMatchObject({
      code: "email_not_confirmed",
    });
    await fetch(await mailLink(account.email), { redirect: "manual" });
    expect((await auth.signInWithPassword(account)).error).toBeNull();
  });
});

describe("resetting a password", () => {
  it("answers the same for an unknown address, and each link works once", async () => {
    const auth = connect();
    await auth.signUp({ email: "dan@demo.test", password: "secret-1" });
    const known = await auth.resetPasswordForEmail("dan@demo.test", { redirectTo });
    expect(await auth.resetPasswordForEmail("nobody@demo.test", { redirectTo })).toEqual(known);

    const link = await mailLink("dan@demo.test");
    const open = async () => (await fetch(link, { redirect: "manual" })).headers.get("location");
    expect(await open()).toMatch(/^http:\/\/localhost:3100\/new-password#access_token=.*type=recovery/);
    expect(await open()).toMatch(/#error=access_denied&error_code=otp_expired$/);
  });
});

describe("staying on this machine", () => {
  it.each([
    { NODE_ENV: "production" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co" },
    { AUTH_ISSUER: "https://project.supabase.co/auth/v1" },
  ])("does not start with %o", async (real) => {
    await expect(startFakeAuth({ env: real as never })).rejects.toThrow(/does not start/);
  });

  it("refuses other host names, other origins and a wrong key", async () => {
    expect(login.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    const status = await new Promise((resolve) => {
      get(login.url, { headers: { host: "evil.example" } }, (reply) => resolve(reply.statusCode));
    });
    expect(status).toBe(403);
    const headers = { origin: "https://evil.example", apikey: "wrong" };
    const reply = await fetch(`${login.url}/auth/v1/user`, { headers });
    expect(reply.status).toBe(401);
    expect(reply.headers.has("access-control-allow-origin")).toBe(false);
  });
});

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
