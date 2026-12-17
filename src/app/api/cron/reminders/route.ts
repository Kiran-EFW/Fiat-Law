import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { leadStore } from "@/lib/leads/store";
import { sendCustomerFollowUp, sendDailyDigestToPrincipal } from "@/lib/leads/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(request: Request): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return { ok: false, status: 503, error: "CRON_SECRET is not configured." };
    }
    return { ok: true };
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return { ok: false, status: 401, error: "Authorization required." };
  }

  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Invalid credentials." };
  }
  return { ok: true };
}

/**
 * Daily morning reminder sweep (invoked by Scalix Cron).
 *
 *  1. Sends Janeevan one digest email listing every lead still in status "new".
 *  2. Sends a polite one-time follow-up to each customer whose lead is still
 *     "new", has not been reminded yet (`customerRemindedAt === null`), is at
 *     least REMINDER_MIN_AGE_HOURS old (default 24h), and is at most
 *     REMINDER_MAX_AGE_DAYS old (default 14d — prevents emailing historical
 *     records if the job is enabled later).
 *
 * Pass `?dryRun=1` to inspect what would be sent without sending or updating.
 */
export async function POST(request: Request) {
  const auth = authorized(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const dryRun = url.searchParams.get("dryRun") === "1" || url.searchParams.get("dryRun") === "true";

  const minAgeHours = Number(process.env.REMINDER_MIN_AGE_HOURS ?? 24);
  const maxAgeDays = Number(process.env.REMINDER_MAX_AGE_DAYS ?? 14);
  const minAgeMs = (Number.isFinite(minAgeHours) ? minAgeHours : 24) * 60 * 60 * 1000;
  const maxAgeMs = (Number.isFinite(maxAgeDays) ? maxAgeDays : 14) * 24 * 60 * 60 * 1000;
  const now = Date.now();

  const newLeads = await leadStore.list({ status: "new", limit: 200 });

  const eligibleForCustomerFollowUp = newLeads.filter((lead) => {
    if (lead.customerRemindedAt) return false;
    if (!lead.email || lead.email.endsWith("-test.in")) return false;
    const createdMs = Date.parse(lead.createdAt);
    if (!Number.isFinite(createdMs)) return false;
    const ageMs = now - createdMs;
    return ageMs >= minAgeMs && ageMs <= maxAgeMs;
  });

  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      newLeadsCount: newLeads.length,
      wouldSendPrincipalDigest: newLeads.length > 0,
      eligibleCustomerFollowUps: eligibleForCustomerFollowUp.map((l) => ({
        id: l.id,
        email: l.email,
        createdAt: l.createdAt,
        kind: l.kind,
      })),
    });
  }

  const principalResult =
    newLeads.length > 0
      ? await sendDailyDigestToPrincipal(newLeads)
      : { ok: true, provider: "none" as const };

  const customerResults: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const lead of eligibleForCustomerFollowUp) {
    const res = await sendCustomerFollowUp(lead);
    if (res.ok) {
      await leadStore.markCustomerReminded(lead.id);
    }
    customerResults.push({ id: lead.id, ok: res.ok, ...(res.error ? { error: res.error } : {}) });
  }

  return NextResponse.json({
    ok: true,
    dryRun: false,
    newLeadsCount: newLeads.length,
    principalDigest: {
      sent: newLeads.length > 0 && principalResult.ok,
      provider: principalResult.provider,
      ...(principalResult.error ? { error: principalResult.error } : {}),
    },
    customerRemindersSent: customerResults.filter((r) => r.ok).length,
    customerResults,
  });
}
