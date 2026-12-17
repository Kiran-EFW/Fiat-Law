import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE, checkBasic, verifySession } from "@/lib/admin-session";
import { leadStore } from "@/lib/leads/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isAdmin(): Promise<boolean> {
  if (!process.env.ADMIN_PASSWORD) {
    return process.env.NODE_ENV !== "production";
  }
  const store = await cookies();
  if (verifySession(store.get(ADMIN_COOKIE)?.value)) return true;
  if (checkBasic((await headers()).get("authorization"))) return true;
  return false;
}

/**
 * Deletes a lead permanently.
 *
 * Implemented as a Route Handler rather than a Server Action so deleting the
 * lead currently viewed on /admin/leads/[id] does not trigger Next.js to
 * re-render that page (which would immediately hit notFound() before the
 * browser can navigate back to /admin/leads).
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Authentication required." }, { status: 401 });
  }

  const { id } = await params;
  if (!id) {
    return NextResponse.json({ ok: false, error: "Missing lead reference." }, { status: 400 });
  }

  try {
    await leadStore.remove(id);
    return NextResponse.json({ ok: true, id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[admin] DELETE /api/admin/leads/[id] failed", error);
    return NextResponse.json({ ok: false, error: "Could not delete this lead." }, { status: 500 });
  }
}
