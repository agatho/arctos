// GET /api/v1/programmes/journeys/[id]/audit-pack?lang=de|en
//
// Returns a print-ready HTML audit pack for a journey:
// - Journey summary with health score
// - Per phase: status, steps, subtasks
// - Per step: description, owner, evidence, links
// - Audit trail (events) of the last 90 days
// - SHA-256 hash at the end for tamper protection
// - Print CSS optimised for A4 (the auditor prints from the browser)
//
// Response: text/html with inline styles. The auditor opens it in the
// browser → Ctrl+P → save as PDF. Lean (no Puppeteer dependency), fit for
// audit.

import {
  db,
  programmeJourney,
  programmeJourneyPhase,
  programmeJourneyStep,
  programmeJourneySubtask,
  programmeStepLink,
  programmeJourneyEvent,
  user as userTable,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { eq, and, isNull, asc, desc, gte, inArray } from "drizzle-orm";
import { createHash } from "crypto";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { outputFormatter, outputTranslator } from "@/lib/output-i18n";
import { programmeLabel } from "@/lib/programme/output-labels";
import {
  programmeDescription,
  programmeName,
  programmeSubtaskTitle,
} from "@/lib/programme/programme-text";

function escapeHtml(s: string | null | undefined): string {
  if (s == null) return "";
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  // ── Load Journey + Org + Owner + Sponsor ─────────────────────────
  const [journey] = await db
    .select()
    .from(programmeJourney)
    .where(
      and(
        eq(programmeJourney.id, id),
        eq(programmeJourney.orgId, ctx.orgId),
        isNull(programmeJourney.deletedAt),
      ),
    )
    .limit(1);
  if (!journey) {
    return Response.json({ error: "Journey not found" }, { status: 404 });
  }

  const [org] = await db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId))
    .limit(1);

  const userIds = [journey.ownerId, journey.sponsorId].filter(
    (x): x is string => x != null,
  );
  const userRows = userIds.length
    ? await db
        .select({
          id: userTable.id,
          name: userTable.name,
          email: userTable.email,
        })
        .from(userTable)
        .where(inArray(userTable.id, userIds))
    : [];
  const userById = new Map(userRows.map((u) => [u.id, u]));

  // ── Phases ──────────────────────────────────────────────────────
  const phases = await db
    .select()
    .from(programmeJourneyPhase)
    .where(eq(programmeJourneyPhase.journeyId, id))
    .orderBy(asc(programmeJourneyPhase.sequence));

  // ── Steps ──────────────────────────────────────────────────────
  const steps = await db
    .select()
    .from(programmeJourneyStep)
    .where(eq(programmeJourneyStep.journeyId, id))
    .orderBy(asc(programmeJourneyStep.sequence));
  const stepsByPhaseId = new Map<string, typeof steps>();
  for (const s of steps) {
    const list = stepsByPhaseId.get(s.phaseId) ?? [];
    list.push(s);
    stepsByPhaseId.set(s.phaseId, list);
  }

  // ── Step Owners + Subtasks + Links ─────────────────────────────
  const stepIds = steps.map((s) => s.id);
  const stepOwnerIds = steps
    .map((s) => s.ownerId)
    .filter((x): x is string => x != null);
  const ownerRows = stepOwnerIds.length
    ? await db
        .select({
          id: userTable.id,
          name: userTable.name,
          email: userTable.email,
        })
        .from(userTable)
        .where(inArray(userTable.id, stepOwnerIds))
    : [];
  const ownerById = new Map(ownerRows.map((u) => [u.id, u]));

  const subtasks = stepIds.length
    ? await db
        .select()
        .from(programmeJourneySubtask)
        .where(inArray(programmeJourneySubtask.journeyStepId, stepIds))
        .orderBy(asc(programmeJourneySubtask.sequence))
    : [];
  const subtasksByStepId = new Map<string, typeof subtasks>();
  for (const s of subtasks) {
    const list = subtasksByStepId.get(s.journeyStepId) ?? [];
    list.push(s);
    subtasksByStepId.set(s.journeyStepId, list);
  }

  const links = stepIds.length
    ? await db
        .select()
        .from(programmeStepLink)
        .where(inArray(programmeStepLink.journeyStepId, stepIds))
    : [];
  const linksByStepId = new Map<string, typeof links>();
  for (const l of links) {
    const list = linksByStepId.get(l.journeyStepId) ?? [];
    list.push(l);
    linksByStepId.set(l.journeyStepId, list);
  }

  // ── Events (last 90 days) ─────────────────────────────────────
  const ninetyDaysAgo = new Date(Date.now() - 90 * 86_400_000);
  const events = await db
    .select()
    .from(programmeJourneyEvent)
    .where(
      and(
        eq(programmeJourneyEvent.journeyId, id),
        gte(programmeJourneyEvent.occurredAt, ninetyDaysAgo),
      ),
    )
    .orderBy(desc(programmeJourneyEvent.occurredAt));

  // ── Aggregate stats ────────────────────────────────────────────
  const totalSteps = steps.length;
  const completedSteps = steps.filter((s) => s.status === "completed").length;
  const totalSubtasks = subtasks.length;
  const completedSubtasks = subtasks.filter(
    (s) => s.status === "completed",
  ).length;
  const totalLinks = links.length;
  const evidenceLinks = links.filter((l) => l.linkType === "evidences").length;

  // ── Render HTML ──────────────────────────────────────────────
  // [OP-497] Labels, status values and dates follow the requesting user's
  // language (`lang` from the programme page); they were German with raw
  // status codes and ISO dates.
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const t = outputTranslator(
    locale,
    "serverOutput.sentences.programmeAuditPack",
  );
  const f = outputFormatter(locale, timeZone);
  const stepStatus = (v: string) => programmeLabel(locale, "status.step", v);
  const ownerName = (uid: string | null) =>
    uid ? (userById.get(uid)?.name ?? userById.get(uid)?.email ?? "—") : "—";

  const generatedAt = new Date().toISOString();
  const generatorEmail = ctx.userId; // limited info; could join user table

  const phaseHtml = phases
    .map((p) => {
      const phaseSteps = stepsByPhaseId.get(p.id) ?? [];
      const stepsHtml = phaseSteps
        .map((s) => {
          const sOwner = s.ownerId
            ? (ownerById.get(s.ownerId)?.name ??
              ownerById.get(s.ownerId)?.email ??
              "—")
            : "—";
          const stepSubtasks = subtasksByStepId.get(s.id) ?? [];
          const stepLinks = linksByStepId.get(s.id) ?? [];
          const subtasksHtml = stepSubtasks
            .map(
              (sub) => `
              <li class="subtask subtask-${sub.status}">
                <span class="status-marker">${
                  sub.status === "completed"
                    ? "✓"
                    : sub.status === "skipped"
                      ? "—"
                      : "•"
                }</span>
                <span class="title">${escapeHtml(programmeSubtaskTitle(locale, sub))}</span>
                ${sub.dueDate ? `<span class="meta">${escapeHtml(t("due"))}: ${f.day(sub.dueDate)}</span>` : ""}
                ${sub.deliverableType ? `<span class="badge">${escapeHtml(sub.deliverableType)}</span>` : ""}
              </li>`,
            )
            .join("");

          const linksHtml = stepLinks
            .map(
              (l) => `
              <li class="link">
                <span class="badge">${escapeHtml(l.targetKind)}</span>
                <span class="badge link-type">${escapeHtml(l.linkType)}</span>
                ${escapeHtml(l.targetLabel)}
                ${l.notes ? `<div class="note">${escapeHtml(l.notes)}</div>` : ""}
              </li>`,
            )
            .join("");

          return `
            <article class="step step-${s.status}">
              <header>
                <h3>${escapeHtml(s.code)} — ${escapeHtml(programmeName(locale, s))}</h3>
                <div class="step-meta">
                  ${s.isoClause ? `<span>${escapeHtml(t("clause"))}: ${escapeHtml(s.isoClause)}</span>` : ""}
                  <span>${escapeHtml(t("status"))}: <strong>${escapeHtml(stepStatus(s.status))}</strong></span>
                  <span>${escapeHtml(t("owner"))}: ${escapeHtml(sOwner)}</span>
                  ${s.dueDate ? `<span>${escapeHtml(t("due"))}: ${f.day(s.dueDate)}</span>` : ""}
                  ${s.isMilestone ? `<span class="badge milestone">${escapeHtml(t("milestone"))}</span>` : ""}
                </div>
              </header>
              ${programmeDescription(locale, s) ? `<p class="step-desc">${escapeHtml(programmeDescription(locale, s) ?? "")}</p>` : ""}
              ${
                stepSubtasks.length > 0
                  ? `<details class="subtasks-block" open><summary>${escapeHtml(t("subtasksSummary", { done: completedCountOf(stepSubtasks), total: stepSubtasks.length }))}</summary><ul>${subtasksHtml}</ul></details>`
                  : ""
              }
              ${
                stepLinks.length > 0
                  ? `<details class="links-block" open><summary>${escapeHtml(t("linksSummary", { count: stepLinks.length }))}</summary><ul>${linksHtml}</ul></details>`
                  : ""
              }
              ${
                s.completionNotes
                  ? `<p class="completion-notes"><em>${escapeHtml(t("completionNote"))}</em> ${escapeHtml(s.completionNotes)}</p>`
                  : ""
              }
            </article>`;
        })
        .join("");

      return `
        <section class="phase">
          <h2>${escapeHtml(t("phase", { name: programmeName(locale, p), pdca: p.pdcaPhase.toUpperCase() }))}</h2>
          <p class="phase-meta">${escapeHtml(t("status"))}: <strong>${escapeHtml(stepStatus(p.status))}</strong> · ${f.day(p.plannedStartDate) || "—"} → ${f.day(p.plannedEndDate) || "—"}</p>
          ${stepsHtml || `<p><em>${escapeHtml(t("noSteps"))}</em></p>`}
        </section>`;
    })
    .join("");

  const eventsHtml = events
    .slice(0, 200) // cap to avoid huge PDFs
    .map(
      (e) => `
      <tr>
        <td>${f.dateTime(e.occurredAt)}</td>
        <td>${escapeHtml(programmeLabel(locale, "events.type", e.eventType))}</td>
        <td>${e.actorId ? escapeHtml(e.actorId.slice(0, 8)) : "—"}</td>
        <td><pre>${escapeHtml(JSON.stringify(e.payload))}</pre></td>
      </tr>`,
    )
    .join("");

  // SHA-256 over the structural payload (without HTML boilerplate), so the
  // auditor can recompute the hash independently.
  const hashPayload = JSON.stringify({
    journeyId: journey.id,
    journeyName: journey.name,
    templateCode: journey.templateCode,
    templateVersion: journey.templateVersion,
    status: journey.status,
    progressPercent: journey.progressPercent,
    stepIds: steps.map((s) => s.id),
    subtaskIds: subtasks.map((s) => s.id),
    linkIds: links.map((l) => l.id),
    eventIds: events.map((e) => e.id),
    generatedAt,
  });
  const hash = createHash("sha256").update(hashPayload).digest("hex");

  const html = `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(t("documentTitle", { name: journey.name }))}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 2rem; color: #0f172a; line-height: 1.5; }
    h1 { font-size: 1.8rem; margin: 0 0 0.5rem; }
    h2 { font-size: 1.2rem; margin: 1.5rem 0 0.5rem; padding: 0.4rem 0.6rem; background: #1e293b; color: #fff; }
    h3 { font-size: 1rem; margin: 0 0 0.3rem; }
    .header-card { border: 2px solid #1e293b; padding: 1rem; margin-bottom: 1rem; }
    .header-card dt { font-weight: 600; color: #475569; }
    .header-card dd { margin: 0 0 0.5rem; }
    .header-card dl { display: grid; grid-template-columns: 200px 1fr; gap: 0.25rem; }
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; margin: 1rem 0; }
    .stat { border: 1px solid #cbd5e1; padding: 0.5rem; }
    .stat .label { font-size: 0.75rem; color: #64748b; text-transform: uppercase; }
    .stat .value { font-size: 1.5rem; font-weight: 600; }
    .phase { margin-bottom: 1.5rem; page-break-inside: avoid; }
    .phase-meta { color: #64748b; font-size: 0.85rem; margin-top: 0; }
    .step { border: 1px solid #cbd5e1; padding: 0.7rem; margin-bottom: 0.5rem; page-break-inside: avoid; }
    .step.step-completed { border-left: 4px solid #10b981; }
    .step.step-blocked { border-left: 4px solid #ef4444; }
    .step.step-in_progress { border-left: 4px solid #3b82f6; }
    .step-meta { font-size: 0.8rem; color: #475569; display: flex; flex-wrap: wrap; gap: 0.7rem; margin-bottom: 0.5rem; }
    .step-desc { font-size: 0.85rem; color: #334155; margin: 0.4rem 0; }
    details { margin-top: 0.5rem; }
    summary { font-size: 0.85rem; font-weight: 600; cursor: pointer; padding: 0.2rem 0; color: #475569; }
    .subtasks-block ul, .links-block ul { list-style: none; padding: 0; margin: 0.3rem 0 0; }
    .subtask, .link { font-size: 0.8rem; padding: 0.2rem 0; display: flex; gap: 0.4rem; align-items: baseline; flex-wrap: wrap; }
    .status-marker { font-weight: 700; width: 0.8rem; }
    .subtask.subtask-completed .title { text-decoration: line-through; color: #64748b; }
    .subtask .meta { font-size: 0.7rem; color: #64748b; }
    .badge { font-size: 0.65rem; padding: 0.05rem 0.3rem; border: 1px solid #cbd5e1; border-radius: 3px; }
    .badge.milestone { background: #fef3c7; border-color: #f59e0b; }
    .badge.link-type { background: #dbeafe; border-color: #93c5fd; }
    .note { font-size: 0.7rem; color: #475569; margin-left: 1rem; font-style: italic; }
    .completion-notes { font-size: 0.8rem; color: #047857; margin-top: 0.4rem; padding: 0.3rem; background: #ecfdf5; }
    table { width: 100%; border-collapse: collapse; font-size: 0.7rem; }
    th, td { border: 1px solid #cbd5e1; padding: 0.3rem; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    pre { white-space: pre-wrap; word-break: break-all; margin: 0; font-size: 0.65rem; }
    .footer { margin-top: 2rem; padding: 1rem; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 0.75rem; }
    .footer code { word-break: break-all; }
    @media print {
      body { padding: 1cm; }
      .phase { page-break-inside: auto; }
      .step { page-break-inside: avoid; }
      details { page-break-inside: avoid; }
    }
    .print-hint { position: fixed; top: 1rem; right: 1rem; background: #1e293b; color: #fff; padding: 0.5rem 1rem; border-radius: 6px; font-size: 0.85rem; }
    @media print { .print-hint { display: none; } }
  </style>
</head>
<body>
  <div class="print-hint">📄 ${escapeHtml(t("printHint"))}</div>

  <h1>${escapeHtml(t("heading", { name: journey.name }))}</h1>
  <div class="header-card">
    <dl>
      <dt>${escapeHtml(t("tenant"))}</dt><dd>${escapeHtml(org?.name ?? "—")}</dd>
      <dt>${escapeHtml(t("journeyId"))}</dt><dd><code>${escapeHtml(journey.id)}</code></dd>
      <dt>${escapeHtml(t("template"))}</dt><dd>${escapeHtml(journey.templateCode)}@${escapeHtml(journey.templateVersion)}</dd>
      <dt>${escapeHtml(t("managementSystem"))}</dt><dd>${escapeHtml(programmeLabel(locale, "msType", journey.msType))}</dd>
      <dt>${escapeHtml(t("status"))}</dt><dd><strong>${escapeHtml(programmeLabel(locale, "status.journey", journey.status))}</strong> · ${escapeHtml(t("progress", { pct: f.number(Math.round(parseFloat(journey.progressPercent.toString()))) }))}</dd>
      <dt>${escapeHtml(t("started"))}</dt><dd>${f.day(journey.startedAt) || "—"}</dd>
      <dt>${escapeHtml(t("targetDate"))}</dt><dd>${f.day(journey.targetCompletionDate) || "—"}</dd>
      <dt>${escapeHtml(t("owner"))}</dt><dd>${escapeHtml(ownerName(journey.ownerId))}</dd>
      <dt>${escapeHtml(t("sponsor"))}</dt><dd>${escapeHtml(ownerName(journey.sponsorId))}</dd>
    </dl>
  </div>

  <div class="stats">
    <div class="stat"><div class="label">${escapeHtml(t("steps"))}</div><div class="value">${completedSteps}/${totalSteps}</div></div>
    <div class="stat"><div class="label">${escapeHtml(t("subtasks"))}</div><div class="value">${completedSubtasks}/${totalSubtasks}</div></div>
    <div class="stat"><div class="label">${escapeHtml(t("evidence"))}</div><div class="value">${evidenceLinks}</div></div>
    <div class="stat"><div class="label">${escapeHtml(t("links"))}</div><div class="value">${totalLinks}</div></div>
  </div>

  ${phaseHtml}

  <h2>${escapeHtml(t("auditTrail"))}</h2>
  ${
    events.length === 0
      ? `<p><em>${escapeHtml(t("noEvents"))}</em></p>`
      : `<table>
          <thead><tr><th>${escapeHtml(t("eventTime"))}</th><th>${escapeHtml(t("eventType"))}</th><th>${escapeHtml(t("eventActor"))}</th><th>${escapeHtml(t("eventPayload"))}</th></tr></thead>
          <tbody>${eventsHtml}</tbody>
        </table>`
  }
  ${events.length > 200 ? `<p><em>${escapeHtml(t("moreEvents", { count: events.length - 200 }))}</em></p>` : ""}

  <div class="footer">
    <strong>${escapeHtml(t("tamperProtection"))}</strong> ${escapeHtml(t("hashIntro"))}<br>
    <code>${hash}</code><br>
    ${escapeHtml(t("generatedBy", { date: f.dateTime(generatedAt), user: generatorEmail }))}<br>
    ${escapeHtml(t("hashBasis"))}
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `inline; filename="audit-pack-${journey.id.slice(0, 8)}.html"`,
    },
  });
});
function completedCountOf(subs: Array<{ status: string }>): number {
  return subs.filter((s) => s.status === "completed").length;
}
