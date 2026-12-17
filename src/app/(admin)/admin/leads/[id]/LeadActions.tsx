"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { LeadNote, LeadStatus } from "@/lib/leads/store";
import { setLeadStatus, addLeadNote } from "../actions";

const STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "proposal_sent", label: "Proposal sent" },
  { value: "instructed", label: "Instructed" },
  { value: "declined", label: "Declined" },
];

export function LeadStatusControl({ id, initialStatus }: { id: string; initialStatus: LeadStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState<LeadStatus>(initialStatus);
  const [savedStatus, setSavedStatus] = useState<LeadStatus>(initialStatus);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await setLeadStatus(id, status);
      if (!res.ok) {
        setFeedback({ kind: "error", text: res.error });
        return;
      }
      setSavedStatus(res.status);
      const label = STATUSES.find((s) => s.value === res.status)?.label ?? res.status;
      setFeedback({
        kind: "ok",
        text:
          res.status === "new"
            ? `Status set to "${label}". This lead will appear in the daily 8:00 AM UK reminder digest.`
            : `Status updated to "${label}". Daily reminders for this lead are now paused.`,
      });
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3 print:hidden">
      <label htmlFor="status" className="sr-only">
        Status
      </label>
      <select
        id="status"
        name="status"
        value={status}
        disabled={isPending}
        onChange={(e) => {
          setStatus(e.target.value as LeadStatus);
          setFeedback(null);
        }}
        className="w-full border border-field bg-parchment px-3 py-2.5 text-[0.875rem] text-ink disabled:opacity-60"
      >
        {STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={isPending || status === savedStatus}
        className="w-full bg-ink px-4 py-2.5 text-[0.875rem] font-medium text-bone transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPending ? "Updating…" : status === savedStatus ? "Status saved" : "Update status"}
      </button>
      {feedback ? (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "border-l-2 border-crimson-600 bg-crimson-50 px-3 py-2 text-[0.75rem] leading-relaxed text-crimson-700"
              : "border-l-2 border-ink bg-parchment px-3 py-2 text-[0.75rem] leading-relaxed text-ink"
          }
        >
          {feedback.text}
        </p>
      ) : null}
    </form>
  );
}

export function LeadNotesPanel({ leadId, initialNotes }: { leadId: string; initialNotes: LeadNote[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState<LeadNote[]>(initialNotes);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    const trimmed = draft.trim();
    if (!trimmed) {
      setFeedback({ kind: "error", text: "Please enter a note before saving." });
      return;
    }
    startTransition(async () => {
      const res = await addLeadNote(leadId, trimmed);
      if (!res.ok) {
        setFeedback({ kind: "error", text: res.error });
        return;
      }
      setNotes((prev) => [res.note, ...prev]);
      setDraft("");
      setFeedback({ kind: "ok", text: "Note saved to timeline." });
      router.refresh();
    });
  }

  return (
    <section>
      <h2 className="text-[0.6875rem] uppercase tracking-[0.12em] text-stone-400">
        Internal notes &amp; conversation log
      </h2>

      <form onSubmit={onSubmit} className="mt-4 space-y-3 print:hidden">
        <label htmlFor="internal-note" className="sr-only">
          Add an internal note
        </label>
        <textarea
          id="internal-note"
          rows={3}
          value={draft}
          disabled={isPending}
          onChange={(e) => {
            setDraft(e.target.value);
            if (feedback) setFeedback(null);
          }}
          placeholder="Log call summary, email reply, conflict check status, or next step…"
          className="w-full resize-y border border-stone-300 bg-parchment px-4 py-3 text-[0.9375rem] leading-relaxed text-ink transition-colors focus:border-crimson-600 disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={isPending || !draft.trim()}
            className="bg-ink px-5 py-2.5 text-[0.875rem] font-medium text-bone transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? "Saving…" : "Add note"}
          </button>
          {feedback ? (
            <p
              role={feedback.kind === "error" ? "alert" : "status"}
              className={feedback.kind === "error" ? "text-[0.8125rem] text-crimson-700" : "text-[0.8125rem] text-stone-600"}
            >
              {feedback.text}
            </p>
          ) : null}
        </div>
      </form>

      {notes.length === 0 ? (
        <p className="mt-5 text-[0.875rem] text-stone-500">
          No internal notes yet. Add call summaries, email notes, or conflict-check updates above.
        </p>
      ) : (
        <ol className="mt-6 space-y-3">
          {notes.map((n) => (
            <li
              key={n.id}
              className={
                n.kind === "status"
                  ? "border-l-2 border-stone-300 bg-bone px-4 py-2.5 text-[0.8125rem] text-stone-600"
                  : "border-l-2 border-crimson-600 bg-parchment px-5 py-4 text-[0.9375rem] text-ink"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.75rem] text-stone-500">
                <span className="font-medium text-stone-700">
                  {n.kind === "status" ? "Status update" : n.author}
                </span>
                <time dateTime={n.createdAt}>
                  {new Date(n.createdAt).toLocaleString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Europe/London",
                  })}{" "}
                  UK
                </time>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap leading-relaxed">{n.body}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function ExportLeadControls({
  leadId,
  markdownSummary,
}: {
  leadId: string;
  markdownSummary: string;
}) {
  function onDownloadMarkdown() {
    const blob = new Blob([markdownSummary], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${leadId}-matter-file.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-3 space-y-2.5 print:hidden">
      <button
        type="button"
        onClick={() => window.print()}
        className="w-full border border-ink bg-bone px-4 py-2.5 text-[0.875rem] font-medium text-ink transition-colors hover:bg-ink hover:text-bone"
      >
        Print / Save as PDF
      </button>
      <button
        type="button"
        onClick={onDownloadMarkdown}
        className="w-full border border-stone-300 bg-parchment px-4 py-2.5 text-[0.8125rem] font-medium text-stone-700 transition-colors hover:border-ink hover:text-ink"
      >
        Download matter file (.md)
      </button>
    </div>
  );
}

export function DeleteLeadControl({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function onConfirmDelete() {
    setError(null);
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/leads/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Could not delete this lead. Please try again.");
        setDeleting(false);
        return;
      }
      router.replace(`/admin/leads?erased=${encodeURIComponent(id)}`);
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
      setDeleting(false);
    }
  }

  if (!confirming) {
    return (
      <div className="mt-3 print:hidden">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          className="w-full border border-crimson-600 px-4 py-2.5 text-[0.875rem] font-medium text-crimson-600 transition-colors hover:bg-crimson-600 hover:text-bone"
        >
          Delete this lead
        </button>
      </div>
    );
  }

  return (
    <div
      className="mt-3 space-y-3 border border-crimson-600/40 bg-crimson-50 p-4 print:hidden"
      role="region"
      aria-label="Confirm deletion"
    >
      <p className="text-[0.8125rem] leading-relaxed text-ink">
        Permanently delete <span className="font-mono font-medium">{id}</span>
        {name ? ` (${name})` : ""}? This cannot be undone.
      </p>
      {error ? (
        <p role="alert" className="text-[0.75rem] text-crimson-700">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={deleting}
          onClick={onConfirmDelete}
          className="flex-1 bg-crimson-600 px-3 py-2 text-[0.8125rem] font-medium text-bone transition-colors hover:bg-crimson-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {deleting ? "Deleting…" : "Confirm delete"}
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => setConfirming(false)}
          className="border border-stone-300 bg-bone px-3 py-2 text-[0.8125rem] text-stone-700 transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
