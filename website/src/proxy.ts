import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, checkBasic, issueSession, sessionCookie, verifySession } from "@/lib/admin-session";
import { audit } from "@/lib/admin-audit";
import { clientKey, rateLimit } from "@/lib/rate-limit";

/**
 * The gate for /admin and the admin API.
 *
 * Next 16 renamed the `middleware` file convention to `proxy`; this is that
 * file. It runs on the Node.js runtime, so node:crypto is available here.
 *
 * Two ways through, in order:
 *
 *  1. a signed `admin_session` cookie, minted by POST /api/admin/login and
 *     verified in constant time. This is the browser path: an unauthenticated
 *     page request is redirected to a real login form at /admin/login rather
 *     than getting a bare 401 the visitor cannot interpret.
 *  2. HTTP Basic credentials — curl, scripted CSV pulls, anything without a
 *     cookie jar. A successful Basic check re-mints the cookie so the next
 *     request takes path 1. Failed Basic attempts are rate limited exactly
 *     like form logins: without that, the challenge repeats on every request
 *     and turns the whole gate into a password oracle.
 *
 * Unauthenticated /api/* calls get a 401 with a Basic challenge, which keeps
 * `curl -u` working while leaving browsers on the form. The cookie alone is
 * not trusted across the app: pages and server functions re-check it via
 * lib/admin-guard, because a matcher change would otherwise silently open
 * the lead data.
 */

// The gate must let its own front door through: the login page renders here,
// and the login endpoint validates the password itself.
const OPEN = ["/admin/login", "/api/admin/login"];

// Same budget as the login form: ten credential checks per ten minutes per
// client, whichever door the guess comes through.
const BASIC_LIMIT = 10;
const BASIC_WINDOW_MS = 10 * 60 * 1000;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    // Never leave the lead pipeline open because someone forgot an env var.
    if (process.env.NODE_ENV === "production") {
      return new NextResponse("Admin access is not configured.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return NextResponse.next();
  }

  if (OPEN.includes(pathname)) return NextResponse.next();

  if (verifySession(request.cookies.get(ADMIN_COOKIE)?.value)) return NextResponse.next();

  const header = request.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    const ip = clientKey(request);
    const limit = rateLimit(`admin-basic:${ip}`, BASIC_LIMIT, BASIC_WINDOW_MS);
    if (!limit.ok) {
      audit("basic_blocked", { ip, userAgent: request.headers.get("user-agent"), path: pathname });
      return new NextResponse(JSON.stringify({ error: "Too many attempts" }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": String(limit.retryAfter) },
      });
    }
    if (checkBasic(header)) {
      audit("basic_success", { ip, userAgent: request.headers.get("user-agent"), path: pathname });
      const response = NextResponse.next();
      response.cookies.set(ADMIN_COOKIE, issueSession(), sessionCookie);
      return response;
    }
    audit("basic_failure", { ip, userAgent: request.headers.get("user-agent"), path: pathname });
  }

  if (pathname.startsWith("/api/")) {
    return new NextResponse(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Basic realm="Fiat Law admin", charset="UTF-8"',
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.redirect(new URL("/admin/login", request.url));
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
