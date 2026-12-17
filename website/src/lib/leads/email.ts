import "server-only";
import { firm } from "@/config/firm";

const DEFAULT_SCALIX_BASE = "https://api.scalix.world";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export interface EmailSendResult {
  ok: boolean;
  provider: "scalix" | "resend" | "none";
  error?: string;
}

/**
 * Sends a transactional email.
 *
 * Provider order:
 *  1. Scalix Email (`POST /v1/email/send/raw`) — used when `SCALIX_EMAIL_API_KEY`
 *     is set, or when `LEADS_EMAIL_PROVIDER=scalix` with `SCALIX_API_KEY`, or as
 *     the default when `SCALIX_API_KEY` is present and `RESEND_API_KEY` is not.
 *  2. Resend (`POST https://api.resend.com/emails`) — used when `RESEND_API_KEY`
 *     is set (and not overridden by `LEADS_EMAIL_PROVIDER=scalix`).
 *
 * Unlike the previous implementation, non-2xx HTTP responses are always logged
 * with status and response body so misconfigured keys or unverified domains
 * never fail silently.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  const providerPref = process.env.LEADS_EMAIL_PROVIDER?.trim().toLowerCase();
  const scalixKey = process.env.SCALIX_EMAIL_API_KEY || process.env.SCALIX_API_KEY;
  const resendKey = process.env.RESEND_API_KEY;

  const useScalix =
    providerPref === "scalix"
      ? Boolean(scalixKey)
      : providerPref === "resend"
        ? false
        : Boolean(process.env.SCALIX_EMAIL_API_KEY || (scalixKey && !resendKey));

  if (useScalix && scalixKey) {
    const base = (process.env.SCALIX_API_URL ?? DEFAULT_SCALIX_BASE).replace(/\/+$/, "");
    const url = `${base}/v1/email/send/raw`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${scalixKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: message.to,
          subject: message.subject,
          html: message.html,
        }),
        cache: "no-store",
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = `Scalix Email ${res.status}: ${body.slice(0, 300)}`;
        console.error(`[email] delivery failed to ${message.to} — ${err}`);
        return { ok: false, provider: "scalix", error: err };
      }

      return { ok: true, provider: "scalix" };
    } catch (error) {
      const err = error instanceof Error ? error.message : String(error);
      console.error(`[email] Scalix Email request error to ${message.to}:`, err);
      return { ok: false, provider: "scalix", error: err };
    }
  }

  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.LEADS_FROM_EMAIL ?? `Fiat Law <noreply@${firm.domain}>`,
          to: [message.to],
          reply_to: message.replyTo,
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
        cache: "no-store",
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = `Resend ${res.status}: ${body.slice(0, 300)}`;
        console.error(`[email] delivery failed to ${message.to} — ${err}`);
        return { ok: false, provider: "resend", error: err };
      }

      return { ok: true, provider: "resend" };
    } catch (error) {
      const err = error instanceof Error ? error.message : String(error);
      console.error(`[email] Resend request error to ${message.to}:`, err);
      return { ok: false, provider: "resend", error: err };
    }
  }

  return { ok: false, provider: "none", error: "No email provider configured" };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Shared editorial email layout matching Fiat Law's palette. */
export function renderEmailLayout(opts: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  footerNote?: string;
}): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f5f2ec;color:#1c1917;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f2ec;padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#faf8f5;border:1px solid #e5dfd5;">
            <tr>
              <td style="padding:28px 32px 20px;border-bottom:2px solid #8b1e2d;">
                <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#8b1e2d;font-weight:600;">
                  ${escapeHtml(opts.eyebrow)}
                </p>
                <h1 style="margin:10px 0 0;font-size:22px;line-height:1.3;color:#1c1917;font-weight:600;">
                  ${escapeHtml(opts.heading)}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;font-size:15px;line-height:1.6;color:#292524;">
                ${opts.bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 26px;border-top:1px solid #e5dfd5;font-size:12px;line-height:1.55;color:#78716c;">
                ${opts.footerNote ?? defaultRegulatoryFooter()}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function defaultRegulatoryFooter(): string {
  return `<p style="margin:0 0 8px;"><strong>${escapeHtml(firm.name)}</strong> · ${escapeHtml(firm.contact.telephoneDisplay)} · <a href="mailto:${escapeHtml(firm.contact.email)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(firm.contact.email)}</a></p>
<p style="margin:0;">${escapeHtml(firm.legalName)} (company no. ${escapeHtml(firm.companyNumber)}) is not authorised or regulated by the Solicitors Regulation Authority and does not carry on reserved legal activities. ${escapeHtml(firm.principal.name)} is a solicitor of the Senior Courts of England and Wales carrying out reserved and regulated legal work through ${escapeHtml(firm.regulatedFirm.legalName)}. Nothing in this email constitutes legal advice or creates a solicitor–client relationship until we are formally instructed.</p>`;
}
