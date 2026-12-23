/** Login tokens signed the way a Supabase project with an ES256 key signs them. */
import { createHash, generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";

export const TOKEN_SECONDS = 3600;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = (text) => JSON.parse(Buffer.from(text, "base64url").toString());

/** The key is new on every start and is never written down. */
export function createTokens(issuer, tokenSeconds = TOKEN_SECONDS) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const keyId = randomUUID();
  const publicKeys = {
    keys: [{ ...publicKey.export({ format: "jwk" }), kid: keyId, alg: "ES256", use: "sig" }],
  };

  function issue(user) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer,
      aud: "authenticated",
      sub: user.id,
      email: user.email,
      role: "authenticated",
      session_id: randomUUID(),
      iat: now,
      exp: now + tokenSeconds,
    };
    const content = `${encode({ alg: "ES256", kid: keyId, typ: "JWT" })}.${encode(claims)}`;
    const signature = sign("sha256", Buffer.from(content), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return {
      token: `${content}.${signature.toString("base64url")}`,
      expiresIn: tokenSeconds,
      expiresAt: claims.exp,
    };
  }

  /** Returns the user id, or null for a token that is forged, changed or out of date. */
  function read(token) {
    const [header, claims, signature] = token.split(".");
    if (!header || !claims || !signature) return null;
    const valid = verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    );
    if (!valid) return null;
    const { sub, exp } = decode(claims);
    return exp > Date.now() / 1000 ? sub : null;
  }

  return { issue, read, publicKeys };
}

/** The same email always gets the same id, so its saved workspace survives a restart. */
export function userIdFor(email) {
  const hex = createHash("sha256").update(`fake-auth:${email}`).digest("hex");
  // Shaped as a version 4 UUID, which is what Supabase hands out.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
