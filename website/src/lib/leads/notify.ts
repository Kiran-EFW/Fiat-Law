import "server-only";
import type { Lead } from "@/lib/leads/store";
import { firm } from "@/config/firm";
import { segmentById } from "@/lib/segments";
import { escapeHtml, renderEmailLayout, sendEmail, type EmailSendResult } from "@/lib/leads/email";

function notifyRecipient(): string {
  return process.env.LEADS_NOTIFY_EMAIL?.trim() || firm.contact.email;
}

function adminUrl(leadId?: string): string {
  return leadId ? `${firm.url}/admin/leads/${encodeURIComponent(leadId)}` : `${firm.url}/admin/leads`;
}

/**
 * Dispatches notifications for a newly created lead:
 *  1. Optional webhook (`LEADS_WEBHOOK_URL`)
 *  2. Instant alert email to Janeevan (`LEADS_NOTIFY_EMAIL` / `firm.contact.email`)
 *  3. Instant confirmation email to the customer (`lead.email`)
 *
 * Failures are logged and never thrown back to the visitor — the lead is
 * already safely stored in the database before this runs.
 */
export async function notifyNewLead(lead: Lead): Promise<void> {
  const summary = summarise(lead);

  const webhook = process.env.LEADS_WEBHOOK_URL;
  if (webhook) {
    try {
      const res = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: summary, lead }),
      });
      if (!res.ok) {
        console.error(`[leads] webhook returned ${res.status}`);
      }
    } catch (error) {
      console.error("[leads] webhook delivery failed", error);
    }
  }

  const principalEmail = notifyRecipient();
  const principalSubject = `${lead.band === "priority" ? "PRIORITY " : ""}New ${lead.kind}: ${lead.name}${lead.company ? ` — ${lead.company}` : ""} (${lead.id})`;

  const [principalRes, customerRes] = await Promise.all([
    sendEmail({
      to: principalEmail,
      replyTo: lead.email || undefined,
      subject: principalSubject,
      text: summary,
      html: renderPrincipalLeadHtml(lead),
    }),
    lead.email && isValidEmail(lead.email)
      ? sendEmail({
          to: lead.email,
          replyTo: principalEmail,
          subject:
            lead.kind === "brief"
              ? `Your UK Entry Brief — ${firm.name} (${lead.id})`
              : `We have received your enquiry — ${firm.name} (${lead.id})`,
          text: renderCustomerConfirmationText(lead),
          html: renderCustomerConfirmationHtml(lead),
        })
      : Promise.resolve<EmailSendResult>({ ok: false, provider: "none", error: "No customer email" }),
  ]);

  if (principalRes.provider === "none" && !webhook) {
    console.info(`[leads] new ${lead.kind} recorded (no email/webhook provider active)\n${summary}`);
  } else {
    console.info(
      `[leads] ${lead.id} notifications — principal:${principalRes.ok ? "ok" : principalRes.error} customer:${customerRes.ok ? "ok" : customerRes.error}`,
    );
  }
}

/**
 * Daily morning digest to Janeevan listing every lead still in status "new".
 */
export async function sendDailyDigestToPrincipal(newLeads: Lead[]): Promise<EmailSendResult> {
  if (newLeads.length === 0) {
    return { ok: true, provider: "none" };
  }

  const principalEmail = notifyRecipient();
  const count = newLeads.length;
  const subject = `${firm.name} daily reminder: ${count} uncontacted ${count === 1 ? "lead" : "leads"} awaiting reply`;

  const rowsHtml = newLeads
    .map((lead) => {
      const age = formatAge(lead.createdAt);
      const kindLabel = lead.kind === "brief" ? "UK Entry Brief" : "Enquiry";
      const contact = [
        lead.email ? `<a href="mailto:${escapeHtml(lead.email)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(lead.email)}</a>` : "",
        lead.phone ? escapeHtml(lead.phone) : "",
      ]
        .filter(Boolean)
        .join(" · ");

      return `<tr>
        <td style="padding:12px 0;border-bottom:1px solid #e5dfd5;vertical-align:top;">
          <div style="font-size:12px;color:#78716c;">
            <a href="${escapeHtml(adminUrl(lead.id))}" style="color:#8b1e2d;font-weight:600;text-decoration:none;">${escapeHtml(lead.id)}</a> · ${escapeHtml(kindLabel)} · ${escapeHtml(lead.band)} (${lead.score}/100) · ${escapeHtml(age)}
          </div>
          <div style="margin-top:4px;font-size:15px;font-weight:600;color:#1c1917;">
            ${escapeHtml(lead.name)}${lead.company ? ` — ${escapeHtml(lead.company)}` : ""}
          </div>
          ${contact ? `<div style="margin-top:2px;font-size:13px;color:#57534e;">${contact}</div>` : ""}
          ${lead.recommendation?.route?.name ? `<div style="margin-top:4px;font-size:13px;color:#44403c;">Route: ${escapeHtml(lead.recommendation.route.name)}</div>` : ""}
          ${lead.notes ? `<div style="margin-top:4px;font-size:13px;color:#57534e;">${escapeHtml(truncate(lead.notes, 180))}</div>` : ""}
        </td>
      </tr>`;
    })
    .join("");

  const bodyHtml = `
    <p style="margin:0 0 16px;">You have <strong>${count}</strong> ${count === 1 ? "submission" : "submissions"} still marked <strong>new</strong> in the Fiat Law console:</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #e5dfd5;">
      ${rowsHtml}
    </table>
    <p style="margin:24px 0 0;">
      <a href="${escapeHtml(adminUrl())}" style="display:inline-block;background-color:#8b1e2d;color:#faf8f5;text-decoration:none;padding:12px 20px;font-size:14px;font-weight:500;">
        Open Admin Console
      </a>
    </p>
  `;

  const text = [
    `${firm.name} daily reminder: ${count} uncontacted ${count === 1 ? "lead" : "leads"} awaiting reply`,
    "",
    ...newLeads.map(
      (l) =>
        `- ${l.id} (${formatAge(l.createdAt)}) · ${l.kind} · ${l.name}${l.company ? ` — ${l.company}` : ""} · ${l.email}${l.phone ? ` · ${l.phone}` : ""}`,
    ),
    "",
    `Admin console: ${adminUrl()}`,
  ].join("\n");

  return sendEmail({
    to: principalEmail,
    subject,
    html: renderEmailLayout({
      eyebrow: "Daily Lead Digest",
      heading: `${count} ${count === 1 ? "lead" : "leads"} awaiting response`,
      bodyHtml,
      footerNote: `<p style="margin:0;">Automated morning digest from ${escapeHtml(firm.name)}. Update a lead's status in <a href="${escapeHtml(adminUrl())}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(adminUrl())}</a> once contacted to remove it from future reminders.</p>`,
    }),
    text,
  });
}

/**
 * One-time polite follow-up reminder to a customer whose submission is still
 * marked "new" after the configured wait window.
 */
export async function sendCustomerFollowUp(lead: Lead): Promise<EmailSendResult> {
  if (!lead.email || !isValidEmail(lead.email)) {
    return { ok: false, provider: "none", error: "No valid customer email" };
  }

  const principalEmail = notifyRecipient();
  const kindNoun = lead.kind === "brief" ? "UK Entry Brief" : "enquiry";
  const firstName = lead.name.trim().split(/\s+/)[0] || "there";

  const bodyHtml = `
    <p style="margin:0 0 14px;">Dear ${escapeHtml(firstName)},</p>
    <p style="margin:0 0 14px;">
      This is a brief follow-up regarding your ${escapeHtml(kindNoun)} submitted to ${escapeHtml(firm.name)}
      (reference <strong>${escapeHtml(lead.id)}</strong>).
    </p>
    <p style="margin:0 0 14px;">
      Your details are with ${escapeHtml(firm.principal.name)} for personal review. If your matter is time-sensitive,
      or if you have additional context you would like to share before we speak, please reply directly to
      <a href="mailto:${escapeHtml(firm.contact.email)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(firm.contact.email)}</a>
      or telephone us on <a href="tel:${escapeHtml(firm.contact.telephone)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(firm.contact.telephoneDisplay)}</a>.
    </p>
    <p style="margin:0;">With regards,<br/><strong>${escapeHtml(firm.name)}</strong></p>
  `;

  const text = [
    `Dear ${firstName},`,
    "",
    `This is a brief follow-up regarding your ${kindNoun} submitted to ${firm.name} (reference ${lead.id}).`,
    "",
    `Your details are with ${firm.principal.name} for personal review. If your matter is time-sensitive, or if you have additional context to share, please reply directly to ${firm.contact.email} or call ${firm.contact.telephoneDisplay}.`,
    "",
    `With regards,`,
    firm.name,
  ].join("\n");

  return sendEmail({
    to: lead.email,
    replyTo: principalEmail,
    subject: `Following up on your ${firm.name} ${kindNoun} (${lead.id})`,
    html: renderEmailLayout({
      eyebrow: `Reference ${lead.id}`,
      heading: `Following up on your ${kindNoun}`,
      bodyHtml,
    }),
    text,
  });
}

/* ---------------------------------------------------------------- templates */

function renderPrincipalLeadHtml(lead: Lead): string {
  const segment = lead.segment ? segmentById[lead.segment as keyof typeof segmentById] : undefined;
  const details: Array<[string, string]> = [
    ["Reference", lead.id],
    ["Type", lead.kind === "brief" ? "UK Entry Brief" : "Contact Enquiry"],
    ["Score", `${lead.score}/100 (${lead.band})`],
    ["Name", [lead.name, lead.role].filter(Boolean).join(", ")],
    ...(lead.company ? [["Company", lead.company] as [string, string]] : []),
    ...(lead.email ? [["Email", lead.email] as [string, string]] : []),
    ...(lead.phone ? [["Telephone", lead.phone] as [string, string]] : []),
    ...(segment ? [["Segment", `${segment.code} · ${segment.name}`] as [string, string]] : []),
    ...(lead.recommendation?.route?.name
      ? [["Recommended route", lead.recommendation.route.name] as [string, string]]
      : []),
  ];

  const rowsHtml = details
    .map(
      ([label, val]) => `<tr>
        <td style="padding:6px 12px 6px 0;font-size:13px;color:#78716c;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:6px 0;font-size:14px;color:#1c1917;font-weight:500;">${
          label === "Email"
            ? `<a href="mailto:${escapeHtml(val)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(val)}</a>`
            : label === "Telephone"
              ? `<a href="tel:${escapeHtml(val)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(val)}</a>`
              : escapeHtml(val)
        }</td>
      </tr>`,
    )
    .join("");

  const answersLine = lead.answers
    ? [
        lead.answers.entityStatus && `Entity: ${lead.answers.entityStatus}`,
        lead.answers.peoplePosition && `People: ${lead.answers.peoplePosition}`,
        lead.answers.sector && `Sector: ${lead.answers.sector}`,
        lead.answers.scale && `Scale: ${lead.answers.scale}`,
        lead.answers.urgency && `Urgency: ${lead.answers.urgency}`,
        lead.answers.detail && `Detail: ${lead.answers.detail}`,
        lead.answers.originCity && `Origin: ${lead.answers.originCity}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const notesHtml = lead.notes
    ? `<div style="margin-top:18px;padding:14px 16px;background-color:#f5f2ec;border-left:3px solid #8b1e2d;font-size:14px;white-space:pre-wrap;">${escapeHtml(lead.notes)}</div>`
    : "";

  const answersHtml = answersLine
    ? `<p style="margin:14px 0 0;font-size:13px;color:#57534e;">${escapeHtml(answersLine)}</p>`
    : "";

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rowsHtml}</table>
    ${answersHtml}
    ${notesHtml}
    <p style="margin:24px 0 0;">
      <a href="${escapeHtml(adminUrl(lead.id))}" style="display:inline-block;background-color:#8b1e2d;color:#faf8f5;text-decoration:none;padding:12px 20px;font-size:14px;font-weight:500;">
        Open Lead in Admin Console
      </a>
    </p>
  `;

  return renderEmailLayout({
    eyebrow: lead.band === "priority" ? "Priority Lead" : "New Website Submission",
    heading: `${lead.name}${lead.company ? ` — ${lead.company}` : ""}`,
    bodyHtml,
    footerNote: `<p style="margin:0;">Sent automatically from ${escapeHtml(firm.url)}. Reply directly to <a href="mailto:${escapeHtml(lead.email)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(lead.email)}</a> or manage this lead at <a href="${escapeHtml(adminUrl())}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(adminUrl())}</a>.</p>`,
  });
}

function renderCustomerConfirmationHtml(lead: Lead): string {
  const firstName = lead.name.trim().split(/\s+/)[0] || "there";
  const isBrief = lead.kind === "brief";

  const routeBlock =
    isBrief && lead.recommendation?.route?.name
      ? `<div style="margin:18px 0;padding:16px 18px;background-color:#f5f2ec;border-left:3px solid #8b1e2d;">
          <p style="margin:0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#8b1e2d;font-weight:600;">Indicative route from your brief</p>
          <p style="margin:6px 0 0;font-size:16px;font-weight:600;color:#1c1917;">${escapeHtml(lead.recommendation.route.name)}</p>
          ${lead.recommendation.route.why ? `<p style="margin:8px 0 0;font-size:14px;color:#44403c;">${escapeHtml(lead.recommendation.route.why)}</p>` : ""}
        </div>`
      : "";

  const messageBlock =
    !isBrief && lead.notes
      ? `<div style="margin:18px 0;padding:14px 16px;background-color:#f5f2ec;border-left:3px solid #d6cfc2;font-size:14px;color:#44403c;white-space:pre-wrap;">${escapeHtml(lead.notes)}</div>`
      : "";

  const bodyHtml = `
    <p style="margin:0 0 14px;">Dear ${escapeHtml(firstName)},</p>
    <p style="margin:0 0 14px;">
      Thank you for ${isBrief ? "completing the UK Entry Brief with" : "writing to"} ${escapeHtml(firm.name)}.
      We have recorded your submission under reference <strong>${escapeHtml(lead.id)}</strong>.
    </p>
    ${routeBlock}
    ${messageBlock}
    <p style="margin:0 0 14px;">
      ${escapeHtml(firm.principal.name)} reads every ${isBrief ? "brief" : "enquiry"} personally and will normally
      reply within one working day. If your matter is urgent, please telephone
      <a href="tel:${escapeHtml(firm.contact.telephone)}" style="color:#8b1e2d;text-decoration:none;">${escapeHtml(firm.contact.telephoneDisplay)}</a>
      rather than wait.
    </p>
    <p style="margin:0;">With regards,<br/><strong>${escapeHtml(firm.name)}</strong></p>
  `;

  return renderEmailLayout({
    eyebrow: `Reference ${lead.id}`,
    heading: isBrief ? "We have received your UK Entry Brief" : "We have received your enquiry",
    bodyHtml,
  });
}

function renderCustomerConfirmationText(lead: Lead): string {
  const firstName = lead.name.trim().split(/\s+/)[0] || "there";
  const isBrief = lead.kind === "brief";
  const lines = [
    `Dear ${firstName},`,
    "",
    `Thank you for ${isBrief ? "completing the UK Entry Brief with" : "writing to"} ${firm.name}.`,
    `Reference: ${lead.id}`,
  ];
  if (isBrief && lead.recommendation?.route?.name) {
    lines.push("", `Indicative route: ${lead.recommendation.route.name}`);
    if (lead.recommendation.route.why) lines.push(lead.recommendation.route.why);
  }
  lines.push(
    "",
    `${firm.principal.name} reads every ${isBrief ? "brief" : "enquiry"} personally and will normally reply within one working day. If your matter is urgent, please call ${firm.contact.telephoneDisplay}.`,
    "",
    "With regards,",
    firm.name,
    `${firm.contact.telephoneDisplay} · ${firm.contact.email}`,
  );
  return lines.join("\n");
}

function summarise(lead: Lead): string {
  const segment = lead.segment ? segmentById[lead.segment as keyof typeof segmentById] : undefined;
  const lines = [
    `${lead.id} · score ${lead.score}/100 (${lead.band})`,
    `${lead.name}${lead.role ? `, ${lead.role}` : ""}${lead.company ? ` — ${lead.company}` : ""}`,
    `${lead.email}${lead.phone ? ` · ${lead.phone}` : ""}`,
  ];
  if (segment) lines.push(`Segment ${segment.code} · ${segment.name}`);
  if (lead.answers) {
    const a = lead.answers;
    lines.push(
      [
        a.entityStatus && `entity: ${a.entityStatus}`,
        a.peoplePosition && `people: ${a.peoplePosition}`,
        a.sector && `sector: ${a.sector}`,
        a.scale && `scale: ${a.scale}`,
        a.urgency && `urgency: ${a.urgency}`,
        a.detail && `detail: ${a.detail}`,
        a.originCity && `from: ${a.originCity}`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (lead.recommendation?.route?.name) lines.push(`Recommended route: ${lead.recommendation.route.name}`);
  if (lead.notes) lines.push(`\nNotes:\n${lead.notes}`);
  if (lead.source?.landingPath) {
    lines.push(
      `\nSource: ${lead.source.landingPath}${lead.source.utmSource ? ` · utm_source=${lead.source.utmSource}` : ""}${
        lead.source.referrer ? ` · ref=${lead.source.referrer}` : ""
      }`,
    );
  }
  if (lead.durationMs) lines.push(`Completed in ${Math.round(lead.durationMs / 1000)}s`);
  lines.push(`\nAdmin: ${adminUrl(lead.id)}`);
  return lines.filter(Boolean).join("\n");
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function formatAge(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const hours = Math.floor(ms / (60 * 60 * 1000));
  if (hours < 1) return "<1h ago";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max - 1)}…`;
}
