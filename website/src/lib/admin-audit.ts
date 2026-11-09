/**
 * Admin auth audit trail.
 *
 * One line per authentication event on stdout — the container's log stream is
 * where these end up. A practice with no users and no dashboard still needs
 * to answer "was anyone trying to get in, and when did you get in": without a
 * trail, a breach of enquiry records is invisible until the ICO asks.
 *
 * Never log a password or a cookie value. IP and user-agent are already the
 * most identifying things worth keeping; everything else is noise.
 *
 * Imported by proxy.ts, which bundles separately from the app: no
 * `server-only`, no `next/headers`, no I/O beyond console.
 */

type AuthEvent =
  | "login_success"
  | "login_failure"
  | "login_blocked"
  | "basic_success"
  | "basic_failure"
  | "basic_blocked"
  | "logout";

interface AuditFields {
  ip?: string | null;
  userAgent?: string | null;
  path: string;
  detail?: string;
}

/** Quote, newline-strip and cap so one event is always exactly one log line. */
function field(value: string, limit = 200): string {
  return JSON.stringify(value.replace(/[\r\n]+/g, " ").slice(0, limit));
}

export function audit(event: AuthEvent, { ip, userAgent, path, detail }: AuditFields): void {
  const parts = [
    `[admin-auth] ${new Date().toISOString()} event=${event}`,
    `ip=${field(ip ?? "unknown", 45)}`,
    `path=${field(path, 120)}`,
    `ua=${field(userAgent ?? "", 200)}`,
  ];
  if (detail) parts.push(`detail=${field(detail, 120)}`);
  console.log(parts.join(" "));
}
