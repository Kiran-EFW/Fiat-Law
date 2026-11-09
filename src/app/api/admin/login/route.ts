import { NextResponse } from "next/server";
import { ADMIN_COOKIE, issueSession, safeEqual, sessionCookie } from "@/lib/admin-session";
import { audit } from "@/lib/admin-audit";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mints the signed session cookie the proxy then waves through. The proxy
 * holds this path open, so the only thing standing between the internet and
 * the lead table is this password check — hence the rate limit (ten per ten
 * minutes per client IP is generous for one partner typing a shared secret),
 * the constant-time comparison, and the audit trail: a shared password with
 * no logs is a shared password with no way to know it walked out the door.
 */

let weakWarned = false;

export async function POST(request: Request) {
  const ip = clientKey(request);
  const userAgent = request.headers.get("user-agent");

  if (!weakWarned && process.env.NODE_ENV === "production") {
    weakWarned = true;
    const pw = process.env.ADMIN_PASSWORD ?? "";
    if (pw.length < 16) {
      console.warn(
        `[admin-auth] ADMIN_PASSWORD is ${pw.length} characters; one shared secret below 16 chars is guessable despite the rate limit. Rotate it: openssl rand -base64 24`,
      );
    }
  }

  const limit = rateLimit(`admin-login:${ip}`, 10);
  if (!limit.ok) {
    audit("login_blocked", { ip, userAgent, path: "/api/admin/login", detail: `retry-after=${limit.retryAfter}s` });
    return NextResponse.json(
      { error: "Too many attempts. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  let password = "";
  try {
    password = String(((await request.json()) as { password?: unknown }).password ?? "");
  } catch {
    // A body that is not JSON is simply no password; fall through to 401.
  }

  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
  if (!ADMIN_PASSWORD || !safeEqual(password, ADMIN_PASSWORD)) {
    audit("login_failure", { ip, userAgent, path: "/api/admin/login" });
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  audit("login_success", { ip, userAgent, path: "/api/admin/login" });
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, issueSession(), sessionCookie);
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, "", { maxAge: 0, path: "/" });
  return response;
}
