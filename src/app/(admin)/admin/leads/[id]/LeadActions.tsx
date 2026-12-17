"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { LeadStatus } from "@/lib/leads/store";
import { setLeadStatus, deleteLead } from "../actions";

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
    <form onSubmit={onSubmit} className="mt-3 space-y-3">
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

export function DeleteLeadControl({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onConfirmDelete() {
    setError(null);
    startTransition(async () => {
      const res = await deleteLead(id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.replace(`/admin/leads?erased=${encodeURIComponent(res.id)}`);
      router.refresh();
    });
  }

  if (!confirming) {
    return (
      <div className="mt-3">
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
    <div className="mt-3 space-y-3 border border-crimson-600/40 bg-crimson-50 p-4" role="region" aria-label="Confirm deletion">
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
          disabled={isPending}
          onClick={onConfirmDelete}
          className="flex-1 bg-crimson-600 px-3 py-2 text-[0.8125rem] font-medium text-bone transition-colors hover:bg-crimson-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Deleting…" : "Confirm delete"}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={() => setConfirming(false)}
          className="border border-stone-300 bg-bone px-3 py-2 text-[0.8125rem] text-stone-700 transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
