/**
 * A small stand-in for Supabase Auth, for tests only. The app's real supabase-js client and the
 * API's real token check run against it unchanged.
 */
import { createServer } from "node:http";
import { createAccounts, Refusal } from "./accounts.mjs";
import { isLoopback, refuseProduction } from "./safety.mjs";
import { createTokens } from "./tokens.mjs";

export const PUBLIC_KEY = "fake-public-key";
const HOST = "127.0.0.1";
const MAX_BODY = 10_000;

/** Port 0 picks a free one. Returns the address to use as the Supabase URL. */
export async function startFakeAuth({ port = 0, tokenSeconds, env = process.env } = {}) {
  refuseProduction(env);
  // The issuer holds the port, which is known only once the server listens.
  let handle;
  const server = createServer((request, response) => handle(request, response));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, resolve);
  });
  const url = `http://${HOST}:${server.address().port}`;
  handle = createHandler(url, tokenSeconds);

  const close = () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  return { url, close };
}

function createHandler(url, tokenSeconds) {
  const issuer = `${url}/auth/v1`;
  const tokens = createTokens(issuer, tokenSeconds);
  const accounts = createAccounts(tokens);
  const routes = createRoutes(accounts, tokens, `${issuer}/verify`);

  return async (request, response) => {
    const { origin } = request.headers;
    if (origin && isLoopback(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT");
      const asked = request.headers["access-control-request-headers"];
      if (asked) response.setHeader("Access-Control-Allow-Headers", asked);
    }
    // Another site's name can be pointed at this machine, so the name asked for must be ours.
    if (!isLoopback(`http://${request.headers.host}`)) return reply(response, 403, {});
    if (request.method === "OPTIONS") return reply(response, 204);

    try {
      const address = new URL(request.url, url);
      const route = routes[`${request.method} ${address.pathname}`];
      if (!route) throw new Refusal(404, "not_found", "Not part of the fake login");
      if (!route.open && request.headers.apikey !== PUBLIC_KEY) {
        throw new Refusal(401, "no_api_key", "Invalid API key");
      }
      const query = address.searchParams;
      const token = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
      const result = await route.run({ body: await readBody(request), query, token });
      if (result?.redirect) response.setHeader("Location", result.redirect);
      reply(response, result?.redirect ? 303 : result ? 200 : 204, result);
    } catch (error) {
      if (!(error instanceof Refusal)) return reply(response, 500, { msg: "Fake login failed" });
      const { status, code, message } = error;
      reply(response, status, { code: status, error_code: code, msg: message });
    }
  };
}

function createRoutes(accounts, tokens, verifyUrl) {
  const email = (body) => String(body.email ?? "").trim().toLowerCase();
  const redirect = (query) => {
    const target = query.get("redirect_to") ?? "";
    if (!isLoopback(target)) throw new Refusal(400, "validation_failed", "Redirect not allowed");
    return target;
  };

  return {
    "GET /auth/v1/.well-known/jwks.json": { open: true, run: () => tokens.publicKeys },
    // What would have been emailed, for tests that need to follow a link.
    "GET /test/mail": {
      open: true,
      run: ({ query }) => ({ mail: accounts.mail.filter(({ to }) => to === query.get("email")) }),
    },
    "GET /auth/v1/verify": {
      open: true,
      run: ({ query }) => {
        const opened = accounts.openLink(query.get("token"));
        const result = opened
          ? { ...opened.session, user: undefined, type: opened.type }
          : { error: "access_denied", error_code: "otp_expired" };
        const known = Object.entries(result).filter(([, value]) => value !== undefined);
        return { redirect: `${redirect(query)}#${new URLSearchParams(known)}` };
      },
    },
    "POST /auth/v1/signup": {
      run: ({ body, query }) => {
        const target = query.has("redirect_to") ? redirect(query) : "";
        return accounts.signUp(email(body), body.password, target, verifyUrl);
      },
    },
    "POST /auth/v1/token": {
      run: ({ body, query }) =>
        query.get("grant_type") === "refresh_token"
          ? accounts.refresh(body.refresh_token)
          : accounts.signIn(email(body), body.password),
    },
    "POST /auth/v1/recover": {
      run: ({ body, query }) => {
        accounts.sendAgain("recovery", email(body), redirect(query), verifyUrl);
        return {};
      },
    },
    "POST /auth/v1/resend": {
      run: ({ body, query }) => {
        accounts.sendAgain("signup", email(body), redirect(query), verifyUrl);
        return {};
      },
    },
    "GET /auth/v1/user": { run: ({ token }) => accounts.publicUser(accounts.userFor(token)) },
    "PUT /auth/v1/user": {
      run: ({ token, body }) => {
        const user = accounts.userFor(token);
        accounts.setPassword(user, body.password);
        return accounts.publicUser(user);
      },
    },
    "POST /auth/v1/logout": { run: ({ token }) => accounts.signOut(accounts.userFor(token)) },
  };
}

async function readBody(request) {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Refusal(413, "too_large", "Too large");
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Refusal(400, "bad_json", "Could not parse request body as JSON");
  }
}

function reply(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(status === 204 ? undefined : JSON.stringify(body));
}
