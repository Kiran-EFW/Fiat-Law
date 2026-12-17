import Link from "next/link";
import { notFound } from "next/navigation";
import { leadStore } from "@/lib/leads/store";
import { requireAdmin } from "@/lib/admin-guard";
import { LeadStatusControl, LeadNotesPanel, ExportLeadControls, DeleteLeadControl } from "./LeadActions";
import { answerRows } from "@/lib/brief/labels";
import { segmentById, isSegmentId } from "@/lib/segments";
import { capacityLabel } from "@/config/firm";

export const dynamic = "force-dynamic";

export default async function AdminLeadPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const lead = await leadStore.get(id);
  if (!lead) notFound();

  const leadNotes = await leadStore.listNotes(lead.id);
  const rows = lead.answers ? answerRows(lead.answers) : [];
  const recommendation = lead.recommendation;
  const markdownSummary = buildMatterMarkdown(lead, rows, leadNotes);

  return (
    <div className="mx-auto w-full max-w-[76rem] px-6 py-10">
      <Link href="/admin/leads" className="text-[0.8125rem] text-stone-500 hover:text-crimson-600 print:hidden">
        ← All leads
      </Link>

      {/* Header */}
      <div className="mt-6 flex flex-wrap items-start justify-between gap-6 border-b border-stone-300 pb-7">
        <div>
          <p className="font-mono text-[0.8125rem] text-stone-500">{lead.id}</p>
          <h1 className="mt-2 font-display text-3xl tracking-tight text-ink">{lead.name || "Unnamed enquiry"}</h1>
          <p className="mt-2 text-[0.9375rem] text-stone-600">
            {[lead.role, lead.company].filter(Boolean).join(", ") || "No company given"}
          </p>
          <p className="mt-3 space-x-4 text-[0.875rem]">
            <a href={`mailto:${lead.email}`} className="text-crimson-600 hover:underline">
              {lead.email}
            </a>
            {lead.phone ? (
              <a href={`tel:${lead.phone}`} className="text-crimson-600 hover:underline">
                {lead.phone}
              </a>
            ) : null}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Priority score</p>
          <p className="mt-1 font-display text-4xl tabular-nums text-ink">{lead.score}</p>
          <p className="text-[0.8125rem] uppercase tracking-[0.1em] text-crimson-600">{lead.band}</p>
        </div>
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_18rem] lg:gap-14">
        <div className="min-w-0 space-y-10">
          {/* Answers */}
          <section>
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">What they told us</h2>
            {rows.length === 0 ? (
              <p className="mt-4 text-[0.9375rem] text-stone-500">
                Direct enquiry — no brief answers. The message is below.
              </p>
            ) : (
              <dl className="mt-4 grid gap-px border border-stone-200 bg-stone-200 sm:grid-cols-2">
                {rows.map((row) => (
                  <div key={row.field} className="bg-parchment p-5">
                    <dt className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">{row.question}</dt>
                    <dd className="mt-1.5 text-[0.9375rem] leading-snug text-ink">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {/* Their message */}
          {lead.notes ? (
            <section>
              <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">In their words</h2>
              <p className="mt-4 whitespace-pre-wrap border-l-2 border-crimson-600 bg-parchment p-6 text-[0.9375rem] leading-relaxed text-ink">
                {lead.notes}
              </p>
            </section>
          ) : null}

          {/* What they were shown */}
          {recommendation ? (
            <section>
              <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">
                What the brief told them — read this before you call
              </h2>
              <div className="mt-4 border border-stone-200 bg-parchment p-6">
                <p className="font-display text-xl leading-snug text-ink">{recommendation.headline}</p>

                <p className="mt-6 text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Route</p>
                <p className="mt-1.5 text-[0.9375rem] text-ink">{recommendation.route.name}</p>
                <p className="mt-1 text-[0.875rem] leading-relaxed text-stone-600">{recommendation.route.why}</p>

                <p className="mt-6 text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Sequence</p>
                <ol className="mt-2 space-y-2">
                  {recommendation.sequence.map((step, i) => (
                    <li key={step.title} className="text-[0.875rem] leading-relaxed text-stone-700">
                      <span className="mr-2 font-mono text-[0.75rem] text-crimson-600">{String(i + 1).padStart(2, "0")}</span>
                      {step.title}
                      <span className="text-stone-400">
                        {" "}
                        · {step.elapsed} · {capacityLabel[step.capacity]}
                        {step.criticalPath ? " · critical path" : ""}
                      </span>
                    </li>
                  ))}
                </ol>

                <p className="mt-6 text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">
                  Obstacles they were shown
                </p>
                <ul className="mt-2 space-y-1.5">
                  {recommendation.obstacles.map((o) => (
                    <li key={o.title} className="text-[0.875rem] leading-relaxed text-stone-700">
                      {o.title} <span className="text-stone-400">· {o.source}</span>
                    </li>
                  ))}
                </ul>

                {recommendation.candour ? (
                  <>
                    <p className="mt-6 text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">
                      Where we said not to instruct us
                    </p>
                    <p className="mt-1.5 text-[0.875rem] leading-relaxed text-stone-600">{recommendation.candour}</p>
                  </>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Internal notes & conversation log */}
          <LeadNotesPanel leadId={lead.id} initialNotes={leadNotes} />
        </div>

        {/* Sidebar */}
        <aside className="space-y-8 lg:sticky lg:top-8 lg:self-start">
          <section>
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Status</h2>
            <LeadStatusControl id={lead.id} initialStatus={lead.status} />
          </section>

          <section className="border-t border-stone-200 pt-6">
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Record</h2>
            <dl className="mt-3 space-y-2.5 text-[0.8125rem]">
              <Row label="Kind" value={lead.kind} />
              <Row
                label="Position"
                value={lead.segment && isSegmentId(lead.segment) ? segmentById[lead.segment].name : "—"}
              />
              <Row label="Received" value={new Date(lead.createdAt).toLocaleString("en-GB")} />
              <Row label="Updated" value={new Date(lead.updatedAt).toLocaleString("en-GB")} />
              <Row
                label="Time on brief"
                value={lead.durationMs ? `${Math.round(lead.durationMs / 1000)}s` : "—"}
              />
              <Row label="Channel" value={lead.answers?.contact?.channel ?? "—"} />
              <Row label="Marketing" value={lead.marketingConsent ? "Opted in" : "No"} />
              <Row label="Privacy version" value={lead.privacyVersion || "—"} />
            </dl>
          </section>

          <section className="border-t border-stone-200 pt-6">
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Where they came from</h2>
            <dl className="mt-3 space-y-2.5 text-[0.8125rem]">
              <Row label="Landing" value={lead.source.landingPath ?? "—"} />
              <Row label="Referrer" value={lead.source.referrer ?? "Direct"} />
              <Row label="Campaign" value={lead.source.utmCampaign ?? "—"} />
              <Row label="Source" value={lead.source.utmSource ?? "—"} />
              <Row label="Medium" value={lead.source.utmMedium ?? "—"} />
            </dl>
          </section>

          <section className="border-t border-stone-200 pt-6 print:hidden">
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Export matter file</h2>
            <p className="mt-2 text-[0.75rem] leading-relaxed text-stone-500">
              Save this lead, brief answers, and internal notes for your client or Taylor Rose file.
            </p>
            <ExportLeadControls leadId={lead.id} markdownSummary={markdownSummary} />
          </section>

          <section className="border-t border-stone-200 pt-6 print:hidden">
            <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">Erasure</h2>
            <p className="mt-2 text-[0.75rem] leading-relaxed text-stone-500">
              Deletes the record permanently. Use for a data subject erasure request, or when the retention period has
              run.
            </p>
            <DeleteLeadControl id={lead.id} name={lead.name} />
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-stone-400">{label}</dt>
      <dd className="break-all text-right text-stone-700">{value}</dd>
    </div>
  );
}

function buildMatterMarkdown(
  lead: Awaited<ReturnType<typeof leadStore.get>> & {},
  rows: ReturnType<typeof answerRows>,
  notes: Awaited<ReturnType<typeof leadStore.listNotes>>,
): string {
  const lines: string[] = [
    `# Fiat Law — Matter Intake File (${lead.id})`,
    "",
    `- **Reference:** ${lead.id}`,
    `- **Status:** ${lead.status}`,
    `- **Priority:** ${lead.score}/100 (${lead.band})`,
    `- **Type:** ${lead.kind === "brief" ? "UK Entry Brief" : "Contact Enquiry"}`,
    `- **Received:** ${new Date(lead.createdAt).toLocaleString("en-GB", { timeZone: "Europe/London" })} UK`,
    `- **Name:** ${[lead.name, lead.role].filter(Boolean).join(", ") || "—"}`,
    `- **Company:** ${lead.company || "—"}`,
    `- **Email:** ${lead.email || "—"}`,
    `- **Telephone:** ${lead.phone || "—"}`,
  ];

  if (rows.length > 0) {
    lines.push("", "## UK Entry Brief Answers", "");
    for (const r of rows) lines.push(`- **${r.question}:** ${r.value}`);
  }

  if (lead.notes) {
    lines.push("", "## Client Message", "", lead.notes);
  }

  if (lead.recommendation) {
    lines.push(
      "",
      "## Indicative Position Shown to Client",
      "",
      `**${lead.recommendation.headline}**`,
      "",
      `- **Route:** ${lead.recommendation.route.name}`,
      `- **Rationale:** ${lead.recommendation.route.why}`,
    );
  }

  lines.push("", "## Internal Notes & Activity Log", "");
  if (notes.length === 0) {
    lines.push("_No internal notes recorded yet._");
  } else {
    for (const n of [...notes].reverse()) {
      const ts = new Date(n.createdAt).toLocaleString("en-GB", { timeZone: "Europe/London" });
      lines.push(`- **${ts} UK — ${n.kind === "status" ? "Status" : n.author}:** ${n.body}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
