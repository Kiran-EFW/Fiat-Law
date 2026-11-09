import { redirect } from "next/navigation";

/**
 * /admin has no view of its own; it is the door to the console. Redirecting
 * here beats a 404 on the URL people type first.
 */
export default function AdminIndex() {
  redirect("/admin/leads");
}
