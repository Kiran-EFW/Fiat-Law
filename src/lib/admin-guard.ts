import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, checkBasic, verifySession } from "@/lib/admin-session";

/**
 * Defence-in-depth behind the proxy.
 *
 * proxy.ts is the first gate, but it must not be the only one: a matcher
 * change, or the Next guidance that Server Functions are POSTs to the route
 * they live on rather than separate routes, means the lead data should never
 * depend on the proxy alone. Every page and server function under /admin
 * calls this.
 *
 * Mirrors the proxy's policy exactly: with no password configured, production
 * is already 503 at the gate and development is open, so there is nothing to
 * verify either way. Otherwise a signed session cookie waves you through, and
 * so does a valid HTTP Basic header — the same two doors the proxy accepts,
 * so a request can never pass the gate and then be stranded here.
 */
export async function requireAdmin(): Promise<void> {
  if (!process.env.ADMIN_PASSWORD) return;

  const store = await cookies();
  if (verifySession(store.get(ADMIN_COOKIE)?.value)) return;

  if (checkBasic((await headers()).get("authorization"))) return;

  redirect("/admin/login");
}
