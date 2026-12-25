// GET /api/v1/programmes/journeys/[id]/steps/[stepId]/evidence/suggest
//
// Suggests existing module entries (documents, controls, risks, findings,
// catalog entries) as potential evidence for a subtask. Basis: keyword match
// between step/subtask text and module titles/tags + existing
// programme_evidence tags on the document.
//
// Groundwork for AI refinement in a later sprint — the data structure
// already fits; then replacing the scoring function is enough.

import {
  db,
  programmeJourney,
  programmeJourneyStep,
  document,
  control,
  risk,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { eq, and, isNull, sql, or } from "drizzle-orm";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

interface Suggestion {
  kind: "document" | "control" | "risk";
  id: string;
  title: string;
  score: number;
  /** German summary, kept for API consumers. */
  reason: string;
  /**
   * [OP-497] Why the entry is suggested, as a key under
   * `programme.link.suggestionReason` plus its parameters; the page
   * renders it in the reader's language.
   */
  reasonKey: "tag" | "title" | "control" | "risk";
  reasonParams: Record<string, string | number>;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\säöüß-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

// [OP-532] Data, not text: German and English stopwords for matching
// titles in either language (listed in no-german-in-code.test.ts).
const STOPWORDS = new Set([
  "und",
  "oder",
  "der",
  "die",
  "das",
  "den",
  "dem",
  "des",
  "ein",
  "eine",
  "einen",
  "eines",
  "für",
  "mit",
  "von",
  "zum",
  "zur",
  "sind",
  "ist",
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "have",
  "will",
  "must",
]);

function score(haystack: string, needle: string[]): number {
  const hayLower = haystack.toLowerCase();
  return needle.reduce((acc, term) => {
    const occurrences = hayLower.split(term).length - 1;
    return acc + occurrences * (term.length >= 6 ? 2 : 1);
  }, 0);
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; stepId: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: journeyId, stepId } = await params;

  const [journey] = await db
    .select({ id: programmeJourney.id })
    .from(programmeJourney)
    .where(
      and(
        eq(programmeJourney.id, journeyId),
        eq(programmeJourney.orgId, ctx.orgId),
        isNull(programmeJourney.deletedAt),
      ),
    )
    .limit(1);
  if (!journey) {
    return Response.json({ error: "Journey not found" }, { status: 404 });
  }

  const [step] = await db
    .select()
    .from(programmeJourneyStep)
    .where(
      and(
        eq(programmeJourneyStep.id, stepId),
        eq(programmeJourneyStep.journeyId, journeyId),
        eq(programmeJourneyStep.orgId, ctx.orgId),
      ),
    )
    .limit(1);
  if (!step) {
    return Response.json({ error: "Step not found" }, { status: 404 });
  }

  // Build search context from step name + description + isoClause.
  // [OP-533] Both languages: documents are titled in either.
  const stepText = `${step.name} ${step.nameDe ?? ""} ${step.description ?? ""} ${step.descriptionDe ?? ""} ${step.isoClause ?? ""}`;
  const tokens = tokenize(stepText);
  if (tokens.length === 0) {
    return Response.json({ data: { suggestions: [] } });
  }

  // ── Search documents (org scope, status=approved, with tags containing or matching step.code) ──
  // Simple approach: title LIKE per top token + tag match
  const topTokens = tokens.slice(0, 8);
  const docs = await db
    .select({
      id: document.id,
      title: document.title,
      category: document.category,
      tags: document.tags,
    })
    .from(document)
    .where(
      and(
        eq(document.orgId, ctx.orgId),
        isNull(document.deletedAt),
        or(
          ...topTokens.map(
            (t) => sql`lower(${document.title}) like ${"%" + t + "%"}`,
          ),
        ),
      ),
    )
    .limit(50);

  // ── Search controls ──
  // control.title and risk.title are the display fields; .name doesn't
  // exist on these tables (kri uses .name, but control/risk use .title).
  const controls = await db
    .select({
      id: control.id,
      name: control.title,
      description: control.description,
    })
    .from(control)
    .where(
      and(
        eq(control.orgId, ctx.orgId),
        or(
          ...topTokens.map(
            (t) => sql`lower(${control.title}) like ${"%" + t + "%"}`,
          ),
        ),
      ),
    )
    .limit(50);

  // ── Search risks ──
  const risks = await db
    .select({
      id: risk.id,
      name: risk.title,
      description: risk.description,
    })
    .from(risk)
    .where(
      and(
        eq(risk.orgId, ctx.orgId),
        or(
          ...topTokens.map(
            (t) => sql`lower(${risk.title}) like ${"%" + t + "%"}`,
          ),
        ),
      ),
    )
    .limit(50);

  // Score and combine
  const suggestions: Suggestion[] = [];
  for (const d of docs) {
    const titleHits = topTokens.filter((t) =>
      d.title.toLowerCase().includes(t),
    ).length;
    const tagMatch =
      Array.isArray(d.tags) &&
      (d.tags as string[]).some((t) =>
        t.toLowerCase().includes(step.code.toLowerCase()),
      );
    suggestions.push({
      kind: "document",
      id: d.id,
      title: d.title,
      score: score(d.title, topTokens) + (tagMatch ? 10 : 0),
      reason: tagMatch
        ? `Tag contains step code ${step.code}`
        : `Title match (${titleHits} keywords)`,
      reasonKey: tagMatch ? "tag" : "title",
      reasonParams: tagMatch ? { code: step.code } : { count: titleHits },
    });
  }
  for (const c of controls) {
    suggestions.push({
      kind: "control",
      id: c.id,
      title: c.name,
      score: score(c.name + " " + (c.description ?? ""), topTokens),
      reason: `Control name matches the step context`,
      reasonKey: "control",
      reasonParams: {},
    });
  }
  for (const r of risks) {
    suggestions.push({
      kind: "risk",
      id: r.id,
      title: r.name,
      score: score(r.name + " " + (r.description ?? ""), topTokens),
      reason: `Risk name matches the step context`,
      reasonKey: "risk",
      reasonParams: {},
    });
  }

  // Sort by score desc, take top 15
  suggestions.sort((a, b) => b.score - a.score);
  const top = suggestions.filter((s) => s.score > 0).slice(0, 15);

  return Response.json({
    data: {
      stepCode: step.code,
      tokens: topTokens,
      suggestions: top,
    },
  });
});
