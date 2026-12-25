import { redirect } from "next/navigation";

// R-01 fix: /audit/findings returned 404 so far because the route did not
// exist. The audit dashboard quick nav links there, though. Since the
// central findings UI lives under /controls/findings (shared entity across
// ICS, audit, BCMS), we redirect here to /controls/findings and
// pin the source filter to "audit", so that the user only sees audit findings
// -- i.e. exactly what the quick nav tile implies.
//
// An audit-specific findings overview of its own (without redirect) can
// be built later if the use cases diverge. For the
// moment, redirect + preselect is the clean UX fix with zero code
// duplication.
export default function AuditFindingsRedirect() {
  redirect("/controls/findings?source=audit");
}
