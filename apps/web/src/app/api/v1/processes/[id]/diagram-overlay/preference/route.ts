/**
 * `GET|PUT /api/v1/processes/:id/diagram-overlay/preference` — the memory of
 * the view selection.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-003] `user_diagram_preference` has existed since
 * migration 0452 and was written by **nobody**; `GrcViewSelect` kept its
 * choice in a React `useState`. Re-measured: outside the schema file there was
 * not a single reference to the table anywhere in the repository. With nine
 * views and twelve role presets, that is the difference between a tool and a
 * demonstration — anyone who sets a view, switches to another process and
 * comes back starts again at "off".
 *
 * [ARCTOS-FULL-2026-08-31 · OP-016] Since migration 0475 the same row also
 * carries the selected **framework** of view F8. The overlay endpoint reads it
 * and emits `diagram.framework`; the selection parameter that `MISSING_TODAY`
 * listed as "belongs to the UI's view selection" thereby has its home there.
 *
 * **Why the scope is `default` and not the process ID.** The header of 0452
 * states this explicitly: `scope` is deliberately a free-form key and not a
 * foreign key to a single process — "a preset that applies to exactly one
 * diagram helps nobody, and a process that someone deletes must not take a
 * preset with it". The process ID in the path therefore determines **only**
 * which object the permission is checked against; storage is per user and
 * tenant.
 *
 * **Why a failure here must remain without consequence.** A display preset is
 * not evidence (0452, "Audit trigger: NO"). If saving fails, the diagram
 * canvas must not stall — the caller in `grc-view-select.tsx` therefore
 * deliberately swallows errors and carries on with the choice held in state.
 */

import { db } from "@grc/db";
import { toRows } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

/** The scope of this preset (0452 §3). */
const SCOPE = "default";

/**
 * The nine views, as a value set.
 *
 * Deliberately repeated here rather than imported from `@grc/bpmn/grc`: a
 * value import would pull the entire GRC layer into this route. A test holds
 * the list against `GRC_VIEWS` so that the repetition does not drift apart —
 * the same solution as in `components/bpmn/grc-view-select.tsx`.
 */
const VIEW_IDS = [
  "modeling",
  "risk-control",
  "compliance",
  "privacy",
  "continuity",
  "operations",
  "organization",
  "architecture",
  "responsibility",
] as const;

const bodySchema = z.object({
  /**
   * `null` explicitly means **off** — and is stored as such. Switching off
   * without storing it would be the more unpleasant half of the finding: the
   * view would come back unasked on every page load.
   */
  activeView: z.enum(VIEW_IDS).nullable(),
  /** Framework code of view F8; `null` = no selection. */
  frameworkCode: z.string().max(40).nullable().optional(),
});

interface PreferenceRow {
  readonly activeView: string | null;
  readonly frameworkCode: string | null;
}

/** Checks module and process reference; returns a response if something is missing. */
async function guard(
  req: Request,
  processId: string,
): Promise<Response | { orgId: string; userId: string }> {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const found = toRows(
    await db.execute(
      sql`SELECT id FROM process
          WHERE id = ${processId} AND org_id = ${ctx.orgId}
            AND deleted_at IS NULL
          LIMIT 1`,
    ),
  );
  if (found.length === 0) {
    return Response.json({ error: "Process not found" }, { status: 404 });
  }
  return { orgId: ctx.orgId, userId: ctx.userId };
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: processId } = await params;
  const gate = await guard(req, processId);
  if (gate instanceof Response) return gate;

  const rows = toRows(
    await db.execute(
      sql`SELECT active_view    AS "activeView",
                 framework_code AS "frameworkCode"
            FROM user_diagram_preference
           WHERE org_id = ${gate.orgId}
             AND user_id = ${gate.userId}
             AND scope = ${SCOPE}
           LIMIT 1`,
    ),
  ) as unknown as PreferenceRow[];

  const row = rows[0];
  return Response.json(
    {
      data: {
        // No stored row means "never chose anything", not "switched off".
        // Both are the same visible result here (`null`), but the difference
        // is stated in this comment so that nobody later derives a preset
        // from the `null`.
        activeView: row?.activeView ?? null,
        frameworkCode: row?.frameworkCode ?? null,
      },
    },
    // User-specific and RLS-filtered: never into a shared cache.
    { headers: { "Cache-Control": "private, no-store" } },
  );
});

export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: processId } = await params;
  const gate = await guard(req, processId);
  if (gate instanceof Response) return gate;

  const parsed = bodySchema.safeParse(await req.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const activeView = parsed.data.activeView;
  // `undefined` (field not sent) and `null` (explicitly deselected) are the
  // same here: the row carries exactly one framework selection, and whoever
  // does not send it has none. Merging with the existing value would be the
  // kind of silent state that can no longer be explained later.
  const frameworkCode = parsed.data.frameworkCode ?? null;

  // An upsert on the existing unique index (0452: `udp_user_scope_uniq` over
  // org_id, user_id, scope). No SELECT beforehand: two view switches in quick
  // succession would otherwise overtake each other.
  await db.execute(
    sql`INSERT INTO user_diagram_preference
          (org_id, user_id, scope, active_view, framework_code)
        VALUES (${gate.orgId}, ${gate.userId}, ${SCOPE},
                ${activeView}, ${frameworkCode})
        ON CONFLICT (org_id, user_id, scope) DO UPDATE
           SET active_view    = EXCLUDED.active_view,
               framework_code = EXCLUDED.framework_code,
               updated_at     = now()`,
  );

  return Response.json(
    { data: { activeView, frameworkCode } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
