/**
 * Admin sessions.
 *
 * There is one shared password and no user model — inventing one for a
 * single-principal practice would be more attack surface, not less. The
 * password is the signing secret: a session cookie is `exp.hmac-sha256` over
 * that expiry, so only someone who already knows the password can mint one,
 * and rotating the password invalidates every session outstanding. Eight hours
 * matches a working day.
 *
 * This file is imported by proxy.ts as well as server code, so it must stay
 * free of `server-only` and `next/headers` — proxy bundles it separately and
 * must never throw on import.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "admin_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 8;

function sign(expires: number): string {
  const secret = process.env.ADMIN_PASSWORD ?? "";
  return createHmac("sha256", secret).update(String(expires)).digest("hex");
}

/** Mint a session value that expires after SESSION_TTL_SECONDS. */
export function issueSession(): string {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return `${expires}.${sign(expires)}`;
}

/** Cookie attributes shared by the login route and the proxy's Basic upgrade. */
export const sessionCookie = {
  httpOnly: true,
  get secure() {
    return process.env.SITE_ENV === "production";
  },
  sameSite: "lax",
  maxAge: SESSION_TTL_SECONDS,
  path: "/",
} as const;

export function verifySession(value: string | undefined | null): boolean {
  if (!process.env.ADMIN_PASSWORD || !value) return false;
  const dot = value.indexOf(".");
  if (dot <= 0) return false;
  const expires = Number(value.slice(0, dot));
  const mac = value.slice(dot + 1);
  if (!Number.isInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = sign(expires);
  if (mac.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(mac, "utf8"), Buffer.from(expected, "utf8"));
}

/**
 * Comparison whose cost does not vary with where the strings first differ.
 * Hashing to a fixed length first means unequal-length secrets leak nothing
 * either — the original byte-by-byte loop is replaced by this two-call form.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHmac("sha256", "length-independent").update(a).digest();
  const hb = createHmac("sha256", "length-independent").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** HTTP Basic check for `ADMIN_USER:ADMIN_PASSWORD`, used by proxy and guards. */
export function checkBasic(header: string | null | undefined): boolean {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || !header?.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = atob(header.slice(6));
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator === -1) return false;
  const given = decoded.slice(0, separator);
  const secret = decoded.slice(separator + 1);
  return safeEqual(given, process.env.ADMIN_USER ?? "fiat") && safeEqual(secret, password);
}
