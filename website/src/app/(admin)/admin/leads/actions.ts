"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { leadStore, type LeadNote, type LeadStatus } from "@/lib/leads/store";
import { requireAdmin } from "@/lib/admin-guard";
import { ADMIN_COOKIE } from "@/lib/admin-session";
import { audit } from "@/lib/admin-audit";

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  proposal_sent: "Proposal sent",
  instructed: "Instructed",
  declined: "Declined",
};

const STATUSES = Object.keys(STATUS_LABELS) as LeadStatus[];

export async function setLeadStatus(
  id: string,
  status: LeadStatus,
): Promise<{ ok: true; status: LeadStatus } | { ok: false; error: string }> {
  await requireAdmin();
  if (!id || !STATUSES.includes(status)) {
    return { ok: false, error: "Invalid lead or status." };
  }
  try {
    await leadStore.setStatus(id, status);
    await leadStore.addNote(id, `Status changed to ${STATUS_LABELS[status]}`, { kind: "status" }).catch((err) => {
      console.error("[admin] could not log status note", err);
    });
    revalidatePath("/admin/leads", "layout");
    return { ok: true, status };
  } catch (error) {
    console.error("[admin] setLeadStatus failed", error);
    return { ok: false, error: "Could not update status. Please try again." };
  }
}

export async function addLeadNote(
  leadId: string,
  rawBody: string,
): Promise<{ ok: true; note: LeadNote } | { ok: false; error: string }> {
  await requireAdmin();
  const body = rawBody.trim();
  if (!leadId) return { ok: false, error: "Missing lead reference." };
  if (!body) return { ok: false, error: "Please enter a note before saving." };
  if (body.length > 5000) return { ok: false, error: "Note is too long (maximum 5,000 characters)." };

  try {
    const note = await leadStore.addNote(leadId, body, { kind: "note", author: "Janeevan" });
    revalidatePath(`/admin/leads/${leadId}`);
    return { ok: true, note };
  } catch (error) {
    console.error("[admin] addLeadNote failed", error);
    return { ok: false, error: "Could not save note. Please try again." };
  }
}

export async function deleteLead(id: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireAdmin();
  if (!id) {
    return { ok: false, error: "Missing lead reference." };
  }
  try {
    await leadStore.remove(id);
    // Revalidate the list page only so the detail page does not re-render into
    // a 404 before the client navigates back to /admin/leads.
    revalidatePath("/admin/leads");
    return { ok: true, id };
  } catch (error) {
    console.error("[admin] deleteLead failed", error);
    return { ok: false, error: "Could not delete this lead. Please try again." };
  }
}

export async function logout() {
  await requireAdmin();
  // Clear on the same path the cookie was set on, or the browser keeps the
  // live one and "logs out" into a still-authenticated console.
  (await cookies()).set(ADMIN_COOKIE, "", { maxAge: 0, path: "/" });
  audit("logout", {
    ip: (await headers()).get("x-forwarded-for"),
    userAgent: (await headers()).get("user-agent"),
    path: "/admin/leads",
  });
  redirect("/admin/login");
}
