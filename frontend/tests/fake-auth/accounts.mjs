/** Accounts, sessions and unsent emails. All of it lives in memory and ends with the process. */
import { randomBytes } from "node:crypto";
import { userIdFor } from "./tokens.mjs";

const secret = () => randomBytes(18).toString("base64url");

/** A refusal in the form Supabase uses. */
export class Refusal extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Addresses that start with "confirm" must open an emailed link before signing in. */
const needsConfirmation = (email) => email.startsWith("confirm");

export function createAccounts(tokens) {
  const users = new Map();
  const refreshTokens = new Map();
  const links = new Map();
  const mail = [];

  const byId = (id) => [...users.values()].find((user) => user.id === id);

  function publicUser(user) {
    return {
      id: user.id,
      aud: "authenticated",
      role: "authenticated",
      email: user.email,
      email_confirmed_at: user.confirmed ? user.createdAt : null,
      created_at: user.createdAt,
      app_metadata: { provider: "email" },
      user_metadata: {},
      identities: [],
    };
  }

  function startSession(user) {
    const { token, expiresIn, expiresAt } = tokens.issue(user);
    const refreshToken = secret();
    refreshTokens.set(refreshToken, user.id);
    return {
      access_token: token,
      token_type: "bearer",
      expires_in: expiresIn,
      expires_at: expiresAt,
      refresh_token: refreshToken,
      user: publicUser(user),
    };
  }

  function sendLink(type, user, redirectTo, verifyUrl) {
    const token = secret();
    links.set(token, { type, userId: user.id });
    const query = new URLSearchParams({ token, type, redirect_to: redirectTo });
    mail.push({ to: user.email, type, link: `${verifyUrl}?${query}` });
  }

  function checkPassword(password) {
    if (typeof password !== "string" || password.length < 6) {
      throw new Refusal(422, "weak_password", "Password should be at least 6 characters.");
    }
  }

  return {
    mail,
    publicUser,

    signUp(email, password, redirectTo, verifyUrl) {
      checkPassword(password);
      if (users.has(email)) {
        // With confirmation on, Supabase does not say that the address is taken.
        if (needsConfirmation(email)) return publicUser(users.get(email));
        throw new Refusal(422, "user_already_exists", "User already registered");
      }
      const user = {
        id: userIdFor(email),
        email,
        password,
        confirmed: !needsConfirmation(email),
        createdAt: new Date().toISOString(),
      };
      users.set(email, user);
      if (user.confirmed) return startSession(user);
      sendLink("signup", user, redirectTo, verifyUrl);
      return publicUser(user);
    },

    signIn(email, password) {
      const user = users.get(email);
      if (!user || user.password !== password) {
        throw new Refusal(400, "invalid_credentials", "Invalid login credentials");
      }
      if (!user.confirmed) throw new Refusal(400, "email_not_confirmed", "Email not confirmed");
      return startSession(user);
    },

    /** Each refresh token works once. */
    refresh(refreshToken) {
      const user = byId(refreshTokens.get(refreshToken));
      if (!user) throw new Refusal(400, "refresh_token_not_found", "Invalid Refresh Token");
      refreshTokens.delete(refreshToken);
      return startSession(user);
    },

    userFor(accessToken) {
      const user = byId(tokens.read(accessToken));
      if (!user) throw new Refusal(403, "bad_jwt", "Invalid token");
      return user;
    },

    setPassword(user, password) {
      checkPassword(password);
      if (user.password === password) {
        throw new Refusal(422, "same_password", "New password should be different");
      }
      user.password = password;
    },

    signOut(user) {
      for (const [token, userId] of refreshTokens) {
        if (userId === user.id) refreshTokens.delete(token);
      }
    },

    /** Says nothing about whether the address has an account, like Supabase. */
    sendAgain(type, email, redirectTo, verifyUrl) {
      const user = users.get(email);
      const due = type === "recovery" ? user : user && !user.confirmed;
      if (due) sendLink(type, user, redirectTo, verifyUrl);
    },

    /** Opens an emailed link, or returns null when it was already used. */
    openLink(token) {
      const link = links.get(token);
      if (!link) return null;
      links.delete(token);
      const user = byId(link.userId);
      user.confirmed = true;
      return { type: link.type, session: startSession(user) };
    },
  };
}
