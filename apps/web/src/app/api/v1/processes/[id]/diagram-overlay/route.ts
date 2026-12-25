/**
 * `GET /api/v1/processes/:id/diagram-overlay` — the endpoint from plan §3.3.6.
 *
 * **One call instead of N.** The diagram canvas used to fetch its GRC details
 * from four separate routes (`/risks`, `/control-coverage`, `/findings`,
 * `/call-links`) and showed them as five HTML badges. The GRC diagram layer
 * (`packages/bpmn/src/grc/**`, 23 layers, 9 views) instead expects a **single**
 * typed record `GrcOverlayData`. This endpoint did not exist until now — which
 * is why the entire layer work was invisible (`STUFE2-C-ABSCHLUSS.md` §5,
 * item 11).
 *
 * **What it guarantees**
 *
 * - *One* RLS check: `withErrorHandler` opens the `requestDbStorage` frame that
 *   `withAuth` needs to bind the org-pinned connection. Without the wrapper the
 *   handler queries the context-less pool and RLS filters every row away — the
 *   most serious finding of the E2E triage (`api.ts:184`).
 * - *One* `computedAt` value: a mandatory field of the contract, so that every
 *   display built from cached data can state how current it is.
 * - **No invented values.** Where today's schema does not carry a contract
 *   field, the field is absent. The reason for each field is kept as an
 *   evaluable list in `lib/grc-overlay.ts` (`MISSING_TODAY`), not as prose.
 *
 * The mapping itself lives in `@/lib/grc-overlay` and is pure; this file only
 * states how the rows are obtained.
 */

import { pgArray, db } from "@grc/db";
import { toRows } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { readRequestLocale } from "@/lib/request-locale";
import {
  buildDiagramOverlay,
  type AssetRow,
  type BiaRow,
  type CalledProcessRow,
  type CommentRow,
  type ConformanceElementRow,
  type ConformanceSummaryRow,
  type ControlRow,
  type DataCategoryRow,
  type DmnRow,
  type DocumentRow,
  type FindingRow,
  type IncidentRow,
  type KriRow,
  type FrameworkRow,
  type LaneRatioRow,
  type LaneRoleRow,
  type LaneRow,
  type RaciRow,
  type RecipientRow,
  type RiskControlRow,
  type RiskRow,
  type RoleRow,
  type RopaRow,
  type SimulationRow,
  type SodRuleRow,
  type StepRow,
  type TransitionRow,
  type WorkItemRow,
} from "@/lib/grc-overlay";

/**
 * The layer groups the caller can deselect individually.
 *
 * The plan names `?layers=risk,control,finding,ropa,…`. Only the groups this
 * endpoint can **actually** populate today are listed here — accepting
 * `layers=ropa` and then delivering nothing would be a promise that is not
 * kept. Unknown names make validation fail instead of being silently ignored.
 */
const GROUPS = [
  "risk",
  "control",
  "finding",
  "asset",
  "raci",
  "line-of-defense",
  "call-activity",
  "comments",
  "framework",
  "operations",
  "dmn",
  // --- STUFE2-E: the groups of the ten layers delivered later ------------
  // They have only been listed here since migrations 0444–0452 made them
  // populatable. Before that, `?layers=ropa` would have made a promise that
  // nobody keeps — which is why the name was a 422 until then.
  "lane",
  "sod",
  "ropa",
  "bia",
  "document",
  "conformance",
  // --- Wave 3b: the two layers that 0454 made possible --------------------
  // [ARCTOS-FULL-2026-08-31 · OP-004/OP-005] The element reference has
  // existed since migration 0454; what was missing were the queries and the
  // layers, not the data. Before that, `?layers=incident` would have been a
  // promise without backing.
  "incident",
  "work-item",
  // [ARCTOS-FULL-2026-08-31 · OP-008] F15. The direction statement that
  // STUFE2-A2-GRC.md §6 missed has been in `kri.direction` since Sprint 2.
  "kri",
] as const;
type Group = (typeof GROUPS)[number];

const querySchema = z.object({
  /** Process version. Checked and stated in the record (§4.1). */
  version: z.string().guid().optional(),
  /** Comma-separated list; if omitted, all groups are delivered. */
  layers: z
    .string()
    .max(400)
    .optional()
    .transform((value) =>
      value === undefined
        ? undefined
        : value
            .split(",")
            .map((part) => part.trim())
            .filter((part) => part.length > 0),
    )
    .refine(
      (parts) => parts === undefined || parts.every((p) => isGroup(p)),
      // The message names the permitted values so that a caller need not guess.
      { message: `layers must be a subset of: ${GROUPS.join(", ")}` },
    ),
  /**
   * Outage simulation (F6): which asset fails, and since when.
   *
   * A **selection parameter**, not a stored fact — which is why it is in the
   * query and not in a table. Without it the endpoint delivers no
   * `diagram.outage`, and the layer stays silent instead of presuming an
   * outage that nobody has assumed.
   */
  outage: z.string().guid().optional(),
  outageElapsed: z.coerce.number().int().min(0).max(525_600).optional(),
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-016] Framework selection for view F8.
   *
   * Like `outage`, a **selection parameter** and not a stored fact — with one
   * difference: choosing a framework is a lasting working setting ("I am
   * currently checking against ISO 27001"), not a question asked afresh on
   * every call. Hence both exist: this parameter wins, and without it the
   * calling user's stored choice from
   * `user_diagram_preference.framework_code` (0475) applies.
   *
   * The value is a `framework_code`, not a key — exactly the quantity that
   * `computeFrameworkElement` compares against.
   */
  framework: z.string().max(40).optional(),
});

function isGroup(value: string): value is Group {
  return (GROUPS as readonly string[]).includes(value);
}

/** ISO 8601 with `Z`, so that `new Date(...)` yields the same in every browser. */
const TS = (column: string) =>
  sql.raw(
    `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
  );

/**
 * Under postgres-js, `db.execute()` returns a `RowList<Record<string,
 * unknown>[]>`; the actual row shape is in the query itself (every column
 * carries an `AS "…"`) but cannot be derived from the SQL template. This one
 * place makes the assertion visible instead of repeating it at twelve call
 * sites — and `toRows` remains the only place where the two driver shapes
 * (`RowList` versus `{ rows }`) are kept apart.
 */
function rowsOf<T>(result: unknown): T[] {
  return toRows(result as Parameters<typeof toRows>[0]) as unknown as T[];
}

function firstRowOf<T>(result: unknown): T | undefined {
  return rowsOf<T>(result)[0];
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

  const { id: processId } = await params;

  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const wanted = new Set<Group>(
    (parsed.data.layers as Group[] | undefined) ?? GROUPS,
  );
  const want = (group: Group): boolean => wanted.has(group);

  // --- Process ------------------------------------------------------------
  const proc = firstRowOf<{ id: string; name: string | null }>(
    await db.execute(
      sql`SELECT id, name FROM process
          WHERE id = ${processId} AND org_id = ${ctx.orgId} AND deleted_at IS NULL
          LIMIT 1`,
    ),
  );
  if (!proc) {
    return Response.json({ error: "Process not found" }, { status: 404 });
  }

  // A specified version must belong to this process. Otherwise the stated
  // state ("Version X") would be a claim about someone else's object.
  let versionId: string | undefined;
  if (parsed.data.version !== undefined) {
    const version = firstRowOf<{ id: string }>(
      await db.execute(
        sql`SELECT id FROM process_version
            WHERE id = ${parsed.data.version} AND process_id = ${processId}
              AND org_id = ${ctx.orgId}
            LIMIT 1`,
      ),
    );
    if (!version) {
      return Response.json({ error: "Version not found" }, { status: 404 });
    }
    versionId = version.id;
  }

  // --- Steps --------------------------------------------------------------
  const steps = rowsOf<StepRow>(
    await db.execute(
      sql`SELECT id,
                 bpmn_element_id           AS "bpmnElementId",
                 line_of_defense           AS "lineOfDefense",
                 called_process_id         AS "calledProcessId",
                 raci_responsible_role_id  AS "raciResponsibleRoleId",
                 raci_accountable_role_id  AS "raciAccountableRoleId",
                 -- STUFE2-E (0445): stable identity across round trips.
                 step_key::text            AS "stepKey"
          FROM process_step
          WHERE process_id = ${processId} AND org_id = ${ctx.orgId}
            AND deleted_at IS NULL
          ORDER BY sequence_order, bpmn_element_id`,
    ),
  );

  const stepIds = steps.map((step) => step.id);
  const empty = stepIds.length === 0;

  // --- Risks --------------------------------------------------------------
  const risks: RiskRow[] =
    empty || !want("risk")
      ? []
      : rowsOf<RiskRow>(
          await db.execute(
            sql`SELECT psr.process_step_id  AS "processStepId",
                       r.id                 AS "riskId",
                       r.title              AS "title",
                       r.risk_score_residual AS "residualScore",
                       r.risk_score_inherent AS "inherentScore",
                       u.name               AS "ownerName",
                       r.treatment_strategy::text AS "treatmentStrategy"
                FROM process_step_risk psr
                JOIN risk r ON r.id = psr.risk_id AND r.deleted_at IS NULL
                LEFT JOIN "user" u ON u.id = r.owner_id
                WHERE psr.org_id = ${ctx.orgId}
                  AND psr.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psr.process_step_id, r.title, r.id`,
          ),
        );

  // --- Controls -----------------------------------------------------------
  //
  // The last test and the most recent evidence come as correlated subqueries,
  // not as further joins: a join over `control_test` multiplies the control
  // rows, and `evidence` is polymorphic (`entity_type`/`entity_id`) and so
  // cannot be joined without a filter anyway.
  const controls: ControlRow[] =
    empty || !want("control")
      ? []
      : rowsOf<ControlRow>(
          await db.execute(
            sql`SELECT psc.process_step_id AS "processStepId",
                       c.id                AS "controlId",
                       c.title             AS "title",
                       c.status::text      AS "status",
                       (SELECT to_char(ct.test_date, 'YYYY-MM-DD')
                          FROM control_test ct
                         WHERE ct.control_id = c.id AND ct.deleted_at IS NULL
                           AND ct.test_date IS NOT NULL
                         ORDER BY ct.test_date DESC LIMIT 1)   AS "lastTestedAt",
                       (SELECT ct.toe_result::text
                          FROM control_test ct
                         WHERE ct.control_id = c.id AND ct.deleted_at IS NULL
                           AND ct.test_date IS NOT NULL
                         ORDER BY ct.test_date DESC LIMIT 1)   AS "lastTestResult",
                       (SELECT ${TS("e.created_at")}
                          FROM evidence e
                         WHERE e.entity_type = 'control' AND e.entity_id = c.id
                           AND e.org_id = ${ctx.orgId} AND e.deleted_at IS NULL
                         ORDER BY e.created_at DESC LIMIT 1)   AS "lastEvidenceAt",
                       -- STUFE2-E (0453). last_test_result and
                       -- last_evidence_at deliberately do NOT exist as columns;
                       -- they stay derived (header comment of the migration).
                       c.is_key                                AS "isKey",
                       c.owner_role_id                         AS "ownerRoleId",
                       ${TS("c.evidence_due_at")}              AS "evidenceDueAt"
                FROM process_step_control psc
                JOIN control c ON c.id = psc.control_id AND c.deleted_at IS NULL
                WHERE psc.org_id = ${ctx.orgId}
                  AND psc.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psc.process_step_id, c.title, c.id`,
          ),
        );

  // --- Risk ↔ control: the join from §3.3.6 -------------------------------
  const riskIds = [...new Set(risks.map((row) => row.riskId))];
  const riskControls: RiskControlRow[] =
    riskIds.length === 0 || controls.length === 0
      ? []
      : rowsOf<RiskControlRow>(
          await db.execute(
            sql`SELECT risk_id AS "riskId", control_id AS "controlId"
                FROM risk_control
                WHERE org_id = ${ctx.orgId}
                  AND risk_id = ANY(${pgArray(riskIds, "uuid[]")})
                ORDER BY risk_id, control_id`,
          ),
        );

  // --- Findings -----------------------------------------------------------
  const findings: FindingRow[] =
    empty || !want("finding")
      ? []
      : rowsOf<FindingRow>(
          await db.execute(
            sql`SELECT process_step_id AS "processStepId",
                       id, title,
                       severity::text  AS "severity",
                       status::text    AS "status",
                       to_char(remediation_due_date, 'YYYY-MM-DD') AS "dueAt"
                FROM finding
                WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
                  AND process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY process_step_id, severity, id`,
          ),
        );

  // --- Assets -------------------------------------------------------------
  const assets: AssetRow[] =
    empty || !want("asset")
      ? []
      : rowsOf<AssetRow>(
          await db.execute(
            sql`SELECT psa.process_step_id       AS "processStepId",
                       a.id                      AS "assetId",
                       a.name                    AS "name",
                       a.protection_goal_class   AS "protectionGoalClass",
                       a.default_confidentiality AS "confidentiality",
                       a.default_integrity       AS "integrity",
                       a.default_availability    AS "availability",
                       a.contact_person          AS "ownerName"
                FROM process_step_asset psa
                JOIN asset a ON a.id = psa.asset_id AND a.deleted_at IS NULL
                WHERE psa.org_id = ${ctx.orgId}
                  AND psa.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psa.process_step_id, a.name, a.id`,
          ),
        );

  // --- RACI rows (0447) — C and I exist exclusively here -------------------
  const raci: RaciRow[] =
    empty || !want("raci")
      ? []
      : rowsOf<RaciRow>(
          await db.execute(
            sql`SELECT process_step_id AS "processStepId",
                       role_id         AS "roleId",
                       raci_role       AS "raciRole"
                FROM process_step_raci
                WHERE org_id = ${ctx.orgId}
                  AND process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY process_step_id, raci_role, role_id`,
          ),
        );

  // --- Lanes (0444) --------------------------------------------------------
  //
  // Carrier and third country are on the lane; the names of the service
  // provider and the organisational unit come via join, so that the response
  // contains no bare identifiers that the diagram layer cannot display.
  const lanes: LaneRow[] = !want("lane")
    ? []
    : rowsOf<LaneRow>(
        await db.execute(
          sql`SELECT pl.bpmn_element_id AS "bpmnElementId",
                     pl.name            AS "name",
                     pl.kind            AS "kind",
                     pl.custom_role_id  AS "roleId",
                     pl.org_unit_id     AS "orgUnitId",
                     ou.name            AS "orgUnitName",
                     pl.vendor_id       AS "vendorId",
                     v.name             AS "vendorName",
                     v.tier::text       AS "vendorRiskClass",
                     pl.is_external     AS "isExternal",
                     pl.third_country   AS "thirdCountry"
              FROM process_lane pl
              LEFT JOIN eam_org_unit ou
                     ON ou.id = pl.org_unit_id AND ou.org_id = ${ctx.orgId}
              LEFT JOIN vendor v
                     ON v.id = pl.vendor_id AND v.org_id = ${ctx.orgId}
                    AND v.deleted_at IS NULL
              WHERE pl.org_id = ${ctx.orgId} AND pl.process_id = ${processId}
              ORDER BY pl.sequence_order, pl.bpmn_element_id`,
        ),
      );

  // --- Roles per lane (F17 breakdown, OP-010) ------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-010] As a rule, more than its carrier role
  // works in a lane. Which ones is stated, since migration 0445, by the column
  // `process_step.lane_step_id` together with `process_step_raci` — before
  // that, lane membership would have had to be guessed geometrically, and a
  // guessed assignment is useless as the basis for a qualification statement.
  //
  // Only if the lane group is wanted as well: otherwise `?layers=raci` would
  // cost a query for a detail that does not appear in the response.
  const laneRoles: LaneRoleRow[] =
    // Without steps there are no RACI rows that could hang off a lane — then
    // the query is skipped entirely instead of joining an empty set.
    empty || lanes.length === 0
      ? []
      : rowsOf<LaneRoleRow>(
          await db.execute(
            sql`SELECT pl.bpmn_element_id AS "bpmnElementId",
                       psr.role_id        AS "roleId"
                FROM process_lane pl
                JOIN process_step ps
                     ON ps.lane_step_id = pl.id
                    AND ps.org_id = ${ctx.orgId}
                    AND ps.deleted_at IS NULL
                JOIN process_step_raci psr
                     ON psr.process_step_id = ps.id
                    AND psr.org_id = ${ctx.orgId}
                WHERE pl.org_id = ${ctx.orgId}
                  AND pl.process_id = ${processId}
                GROUP BY pl.bpmn_element_id, psr.role_id
                ORDER BY pl.bpmn_element_id, psr.role_id`,
          ),
        );

  // --- SoD rules (0446) ----------------------------------------------------
  //
  // Tenant-wide, not process-specific: a segregation-of-duties rule applies
  // between two roles regardless of the diagram in which they meet. Active
  // rules only — a rule that has been revoked stays for traceability but must
  // not produce a conflict.
  const sodRules: SodRuleRow[] = !want("sod")
    ? []
    : rowsOf<SodRuleRow>(
        await db.execute(
          sql`SELECT id,
                     role_a_id     AS "roleAId",
                     role_b_id     AS "roleBId",
                     severity      AS "severity",
                     rationale     AS "rationale",
                     framework_ref AS "frameworkRef"
              FROM sod_rule
              WHERE org_id = ${ctx.orgId} AND is_active
              ORDER BY id`,
        ),
      );

  // --- Roles: R/A of the steps, RACI rows, lane carriers, SoD, controls ----
  const roleIds = [
    ...new Set(
      [
        ...(want("raci")
          ? steps.flatMap((step) => [
              step.raciResponsibleRoleId,
              step.raciAccountableRoleId,
            ])
          : []),
        ...raci.map((row) => row.roleId),
        ...lanes.map((row) => row.roleId),
        // [OP-010] Also the roles that work IN the lane — otherwise the
        // breakdown would show a UUID instead of a role name, and the mapping
        // would discard the row.
        ...laneRoles.map((row) => row.roleId),
        ...sodRules.flatMap((row) => [row.roleAId, row.roleBId]),
        ...controls.map((row) => row.ownerRoleId ?? null),
      ].filter((value): value is string => typeof value === "string"),
    ),
  ];
  const roles: RoleRow[] =
    roleIds.length === 0
      ? []
      : rowsOf<RoleRow>(
          await db.execute(
            sql`SELECT id, name FROM custom_role
                WHERE org_id = ${ctx.orgId} AND id = ANY(${pgArray(roleIds, "uuid[]")})
                ORDER BY id`,
          ),
        );

  // --- Rates per lane role (F17) -------------------------------------------
  //
  // Two rates over the members of the lane role: completed mandatory training
  // and acknowledgement of a mandatory distribution. The two `EXISTS` are the
  // actual point of the query — without them a tenant without mandatory
  // training would be indistinguishable from one in which nobody has completed
  // it, and the canvas would show "0 %" as a finding. The evaluation of this
  // distinction is in `ratio()` in lib/grc-overlay.ts.
  // [ARCTOS-FULL-2026-08-31 · OP-010] The rate query now covers both role
  // sets: the carrier roles of the lanes AND the roles that work in them.
  // Without the second set, the breakdown would have no figures for exactly
  // the roles it was built for.
  const laneRoleIds = [
    ...new Set(
      [
        ...lanes.map((row) => row.roleId),
        ...laneRoles.map((row) => row.roleId),
      ].filter((value): value is string => typeof value === "string"),
    ),
  ];
  const laneRatios: LaneRatioRow[] =
    laneRoleIds.length === 0
      ? []
      : rowsOf<LaneRatioRow>(
          await db.execute(
            sql`SELECT ucr.custom_role_id AS "roleId",
                       COUNT(DISTINCT ucr.user_id)::int AS "memberCount",
                       COUNT(DISTINCT ae.user_id)
                         FILTER (WHERE ae.status = 'completed')::int
                         AS "trainedCount",
                       COUNT(DISTINCT pa.user_id)
                         FILTER (WHERE pa.status = 'acknowledged')::int
                         AS "acknowledgedCount",
                       EXISTS (SELECT 1 FROM academy_course ac
                                WHERE ac.org_id = ${ctx.orgId}
                                  AND ac.is_mandatory) AS "hasMandatoryTraining",
                       EXISTS (SELECT 1 FROM policy_distribution pd
                                WHERE pd.org_id = ${ctx.orgId}
                                  AND pd.is_mandatory) AS "hasMandatoryPolicy"
                FROM user_custom_role ucr
                LEFT JOIN academy_enrollment ae
                       ON ae.user_id = ucr.user_id
                      AND ae.org_id = ${ctx.orgId}
                      AND ae.course_id IN (SELECT id FROM academy_course
                                            WHERE org_id = ${ctx.orgId}
                                              AND is_mandatory)
                LEFT JOIN policy_acknowledgment pa
                       ON pa.user_id = ucr.user_id
                      AND pa.org_id = ${ctx.orgId}
                      AND pa.distribution_id IN (SELECT id FROM policy_distribution
                                                  WHERE org_id = ${ctx.orgId}
                                                    AND is_mandatory)
                WHERE ucr.org_id = ${ctx.orgId}
                  AND ucr.custom_role_id = ANY(${pgArray(laneRoleIds, "uuid[]")})
                GROUP BY ucr.custom_role_id
                ORDER BY ucr.custom_role_id`,
          ),
        );

  // --- Data protection per step (0448) -------------------------------------
  const ropa: RopaRow[] =
    empty || !want("ropa")
      ? []
      : rowsOf<RopaRow>(
          await db.execute(
            sql`SELECT r.process_step_id        AS "processStepId",
                       r.is_processing_activity AS "isProcessingActivity",
                       r.purpose                AS "purpose",
                       r.legal_basis::text      AS "legalBasis",
                       r.retention_months       AS "retentionMonths",
                       r.retention_basis        AS "retentionBasis",
                       r.requires_dpia          AS "requiresDpia",
                       r.dpia_id                AS "dpiaId",
                       d.status::text           AS "dpiaStatus",
                       r.transfer_third_country AS "transferThirdCountry",
                       r.transfer_country       AS "transferCountry",
                       r.transfer_safeguard     AS "transferSafeguard"
                FROM process_step_ropa r
                LEFT JOIN dpia d ON d.id = r.dpia_id AND d.org_id = ${ctx.orgId}
                                AND d.deleted_at IS NULL
                WHERE r.org_id = ${ctx.orgId}
                  AND r.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY r.process_step_id`,
          ),
        );

  const dataCategories: DataCategoryRow[] =
    empty || !want("ropa")
      ? []
      : rowsOf<DataCategoryRow>(
          await db.execute(
            sql`SELECT psdc.process_step_id     AS "processStepId",
                       rdc.id                   AS "id",
                       rdc.category             AS "title",
                       psdc.is_special_category AS "isSpecialCategory"
                FROM process_step_data_category psdc
                JOIN ropa_data_category rdc ON rdc.id = psdc.ropa_data_category_id
                WHERE psdc.org_id = ${ctx.orgId}
                  AND psdc.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psdc.process_step_id, rdc.category, rdc.id`,
          ),
        );

  // Polymorphic: `recipient_id` carries no foreign key (migration 0448), hence
  // exactly two LEFT JOINs and a COALESCE over the name. A row without a
  // resolvable name is dropped in the mapping — showing a bare UUID as the
  // recipient would be worse than no recipient.
  const recipients: RecipientRow[] =
    empty || !want("ropa")
      ? []
      : rowsOf<RecipientRow>(
          await db.execute(
            sql`SELECT psr.process_step_id AS "processStepId",
                       psr.recipient_id    AS "id",
                       COALESCE(v.name, ou.name) AS "title"
                FROM process_step_recipient psr
                LEFT JOIN vendor v
                       ON psr.kind = 'vendor' AND v.id = psr.recipient_id
                      AND v.org_id = ${ctx.orgId} AND v.deleted_at IS NULL
                LEFT JOIN eam_org_unit ou
                       ON psr.kind = 'org_unit' AND ou.id = psr.recipient_id
                      AND ou.org_id = ${ctx.orgId}
                WHERE psr.org_id = ${ctx.orgId}
                  AND psr.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psr.process_step_id, psr.kind, psr.recipient_id`,
          ),
        );

  // --- Continuity per step (0449) ------------------------------------------
  const bia: BiaRow[] =
    empty || !want("bia")
      ? []
      : rowsOf<BiaRow>(
          await db.execute(
            sql`SELECT process_step_id  AS "processStepId",
                       criticality      AS "criticality",
                       mtpd_minutes     AS "mtpdMinutes",
                       rto_minutes      AS "rtoMinutes",
                       rpo_minutes      AS "rpoMinutes",
                       workaround       AS "workaround",
                       workaround_max_duration_minutes
                         AS "workaroundMaxDurationMinutes"
                FROM process_step_bia
                WHERE org_id = ${ctx.orgId}
                  AND process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY process_step_id`,
          ),
        );

  // --- Documents per step (0450) -------------------------------------------
  const documents: DocumentRow[] =
    empty || !want("document")
      ? []
      : rowsOf<DocumentRow>(
          await db.execute(
            sql`SELECT psd.process_step_id AS "processStepId",
                       d.id                AS "id",
                       d.title             AS "title"
                FROM process_step_document psd
                JOIN document d ON d.id = psd.document_id AND d.deleted_at IS NULL
                WHERE psd.org_id = ${ctx.orgId}
                  AND psd.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psd.process_step_id, d.title, d.id`,
          ),
        );

  // --- Conformance (0451) --------------------------------------------------
  //
  // The most recently imported event log of this process is used — the same
  // rule as for the simulation scenario. Averaging over several logs would
  // produce a rate that is in no log.
  //
  // `reworkLoops` = cases in which the activity occurs MORE THAN ONCE. That
  // can be counted directly from `process_event`. `meanDurationMinutes` and
  // `isBottleneck` cannot (one timestamp per event, no lifecycle) and are
  // therefore left out — see MISSING_TODAY.
  const conformanceElements: ConformanceElementRow[] =
    empty || !want("conformance")
      ? []
      : rowsOf<ConformanceElementRow>(
          await db.execute(
            sql`WITH log AS (
                  SELECT id FROM process_event_log
                   WHERE org_id = ${ctx.orgId} AND process_id = ${processId}
                   ORDER BY imported_at DESC, id DESC LIMIT 1
                ),
                mapped AS (
                  SELECT m.activity_name, m.process_step_id, m.match_kind
                    FROM process_event_activity_map m
                    JOIN log ON log.id = m.event_log_id
                   WHERE m.org_id = ${ctx.orgId}
                     AND m.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ),
                per_case AS (
                  SELECT mp.process_step_id AS step_id,
                         e.case_id,
                         COUNT(*)::int AS occurrences
                    FROM process_event e
                    JOIN log ON log.id = e.event_log_id
                    JOIN mapped mp ON mp.activity_name = e.activity
                   WHERE e.org_id = ${ctx.orgId}
                   GROUP BY mp.process_step_id, e.case_id
                ),
                agg AS (
                  SELECT step_id,
                         COUNT(*)::int AS cases,
                         COUNT(*) FILTER (WHERE occurrences > 1)::int AS rework
                    FROM per_case GROUP BY step_id
                )
                SELECT m.process_step_id AS "processStepId",
                       (ARRAY_AGG(m.match_kind ORDER BY
                          CASE m.match_kind
                            WHEN 'exact' THEN 0 WHEN 'manual' THEN 1
                            WHEN 'normalized' THEN 2 WHEN 'fuzzy' THEN 3
                            ELSE 4 END))[1]              AS "matchKind",
                       COALESCE(MAX(a.cases), 0)::int    AS "observedCases",
                       COALESCE(MAX(a.rework), 0)::int   AS "reworkLoops"
                  FROM mapped m
                  LEFT JOIN agg a ON a.step_id = m.process_step_id
                 GROUP BY m.process_step_id
                 ORDER BY m.process_step_id`,
          ),
        );

  // The coverage rate — without it `conformanceGate` explicitly refuses the
  // heatmap, and that is exactly why it is measured here and not estimated:
  // counted events with a mapping divided by counted events.
  const conformanceSummary: ConformanceSummaryRow | undefined = !want(
    "conformance",
  )
    ? undefined
    : rowsOf<ConformanceSummaryRow>(
        await db.execute(
          sql`WITH log AS (
                SELECT id FROM process_event_log
                 WHERE org_id = ${ctx.orgId} AND process_id = ${processId}
                 ORDER BY imported_at DESC, id DESC LIMIT 1
              ),
              totals AS (
                SELECT COUNT(*)::int AS events,
                       COUNT(DISTINCT e.case_id)::int AS traces
                  FROM process_event e JOIN log ON log.id = e.event_log_id
                 WHERE e.org_id = ${ctx.orgId}
              ),
              matched AS (
                SELECT COUNT(*)::int AS events
                  FROM process_event e
                  JOIN log ON log.id = e.event_log_id
                  JOIN process_event_activity_map m
                    ON m.event_log_id = e.event_log_id
                   AND m.activity_name = e.activity
                   AND m.process_step_id IS NOT NULL
                 WHERE e.org_id = ${ctx.orgId} AND m.org_id = ${ctx.orgId}
              ),
              unmapped AS (
                SELECT ARRAY_AGG(DISTINCT e.activity) AS names
                  FROM process_event e
                  JOIN log ON log.id = e.event_log_id
                  LEFT JOIN process_event_activity_map m
                    ON m.event_log_id = e.event_log_id
                   AND m.activity_name = e.activity
                   AND m.process_step_id IS NOT NULL
                 WHERE e.org_id = ${ctx.orgId} AND m.id IS NULL
              )
              SELECT CASE WHEN totals.events > 0
                          THEN matched.events::float8 / totals.events
                     END                                   AS "coverageRatio",
                     COALESCE(unmapped.names, ARRAY[]::varchar[])
                                                           AS "unmappedActivities",
                     NULLIF(totals.traces, 0)              AS "totalTraces",
                     (SELECT r.conformant_traces
                        FROM process_conformance_result r
                        JOIN log ON log.id = r.event_log_id
                       WHERE r.org_id = ${ctx.orgId}
                       ORDER BY r.computed_at DESC LIMIT 1) AS "conformantTraces"
                FROM totals, matched, unmapped`,
        ),
      )[0];

  // --- Observed transitions (F7/B4, migration 0476) ------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-012] From the same event log as the summary
  // above — the most recently imported one. Adding two logs side by side
  // would be a frequency over two different periods under one name.
  //
  // Without the `conformance` group no query is made at all: the edge metric
  // is part of the same statement, and `?layers=` is meant to genuinely query
  // less and not merely deliver less.
  const transitions: TransitionRow[] = !want("conformance")
    ? []
    : rowsOf<TransitionRow>(
        await db.execute(
          sql`WITH log AS (
                SELECT id FROM process_event_log
                 WHERE org_id = ${ctx.orgId} AND process_id = ${processId}
                 ORDER BY imported_at DESC, id DESC LIMIT 1
              )
              SELECT t.from_element_id AS "fromElementId",
                     t.to_element_id   AS "toElementId",
                     t.frequency       AS "frequency",
                     t.probability::float8 AS "probability",
                     t.is_modelled     AS "isModelled"
                FROM process_event_transition_map t
                JOIN log ON log.id = t.event_log_id
               WHERE t.org_id = ${ctx.orgId}
               ORDER BY t.frequency DESC, t.from_element_id, t.to_element_id`,
        ),
      );

  // --- Comments per step --------------------------------------------------
  const comments: CommentRow[] =
    empty || !want("comments")
      ? []
      : rowsOf<CommentRow>(
          await db.execute(
            sql`SELECT pc.entity_id                                   AS "processStepId",
                       COUNT(*)::int                                  AS "totalThreads",
                       COUNT(*) FILTER (WHERE NOT pc.is_resolved)::int AS "openThreads",
                       ${TS("MAX(pc.created_at)")}                    AS "lastAt",
                       (ARRAY_AGG(u.name ORDER BY pc.created_at DESC))[1] AS "lastAuthor"
                FROM process_comment pc
                LEFT JOIN "user" u ON u.id = pc.created_by
                WHERE pc.org_id = ${ctx.orgId}
                  AND pc.process_id = ${processId}
                  AND pc.entity_type = 'process_step'
                  AND pc.parent_comment_id IS NULL
                  AND pc.deleted_at IS NULL
                  AND pc.entity_id = ANY(${pgArray(stepIds, "uuid[]")})
                GROUP BY pc.entity_id
                ORDER BY pc.entity_id`,
          ),
        );

  // --- Framework mappings per step (F8) -------------------------------------
  //
  // `process_step_id` has existed since migration 0443; rows without a step
  // are process-level statements and do not belong to an element (see
  // MISSING_TODAY).
  // [OP-527] The framework chip shows the catalog name in the viewer's
  // language; a catalog without German name keeps the English one.
  const germanFrameworkNames =
    !empty && want("framework") && (await readRequestLocale()) === "de";
  const frameworks: FrameworkRow[] =
    empty || !want("framework")
      ? []
      : rowsOf<FrameworkRow>(
          await db.execute(
            // [ARCTOS-FULL-2026-08-31 · OP-015] `catalog.name` is the display
            // name that `frameworkName` means. It was available all along —
            // the mapping table has always carried `catalog_id` — only nobody
            // read it, and the chip showed the code.
            // LEFT JOIN, because the column is nullable: a mapping without a
            // catalog reference keeps the code and loses nothing.
            // `catalog` is platform-wide (no `org_id`), hence no tenant
            // condition — one here would be a condition on a column that does
            // not exist.
            sql`SELECT pfm.process_step_id AS "processStepId",
                       pfm.id,
                       pfm.framework_code   AS "frameworkCode",
                       pfm.entry_code       AS "entryCode",
                       pfm.entry_title      AS "entryTitle",
                       pfm.mapping_strength AS "mappingStrength",
                       CASE WHEN ${germanFrameworkNames}
                            THEN COALESCE(cat.name_de, cat.name)
                            ELSE cat.name END AS "frameworkName"

                FROM process_framework_mapping pfm
                LEFT JOIN catalog cat ON cat.id = pfm.catalog_id
                WHERE pfm.org_id = ${ctx.orgId}
                  AND pfm.process_id = ${processId}
                  AND pfm.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY pfm.process_step_id, pfm.framework_code,
                         pfm.entry_code, pfm.id`,
          ),
        );

  // --- Framework selection for view F8 (OP-016) ----------------------------
  //
  // Order: explicit parameter before stored choice. The parameter is the
  // question of a single call, the preset is a user's way of working — a
  // preset that overrides an explicit value would be a tool that does not do
  // what it is told.
  //
  // The preset is only read if the `framework` group is wanted at all: a
  // `?layers=lane` should make three queries and not four (the counting test
  // in `process-diagram-overlay.test.ts` pins that down).
  let frameworkSelection: string | undefined = parsed.data.framework;
  if (frameworkSelection === undefined && want("framework")) {
    const stored = firstRowOf<{ frameworkCode: string | null }>(
      await db.execute(
        sql`SELECT framework_code AS "frameworkCode"
              FROM user_diagram_preference
             WHERE org_id = ${ctx.orgId}
               AND user_id = ${ctx.userId}
               AND scope = 'default'
             LIMIT 1`,
      ),
    );
    frameworkSelection = stored?.frameworkCode ?? undefined;
  }
  // The display name comes from the same rows that are loaded anyway — a
  // second query against `catalog` would be a query for one word. If the code
  // is found on no step of this process, the name is omitted:
  // `summarizeFramework` then reverts to the code, and the header honestly
  // states "0 requirements" instead of a name without backing.
  const frameworkName = frameworkSelection
    ? frameworks.find(
        (row) => row.frameworkCode === frameworkSelection && row.frameworkName,
      )?.frameworkName
    : undefined;

  // --- Simulation parameters -----------------------------------------------
  //
  // `activity_id` is the BPMN element ID. The most recently updated scenario
  // of this process is used; averaging over several scenarios would be a
  // number that is in no scenario.
  const simulation: SimulationRow[] = !want("operations")
    ? []
    : rowsOf<SimulationRow>(
        await db.execute(
          sql`SELECT sap.activity_id                    AS "activityId",
                     sap.duration_most_likely::float8   AS "durationMostLikely",
                     sap.cost_per_execution::float8     AS "costPerExecution",
                     s.case_count                       AS "executions"
              FROM simulation_activity_param sap
              JOIN simulation_scenario s ON s.id = sap.scenario_id
              WHERE s.org_id = ${ctx.orgId} AND s.process_id = ${processId}
                AND s.id = (SELECT id FROM simulation_scenario
                             WHERE org_id = ${ctx.orgId} AND process_id = ${processId}
                             ORDER BY updated_at DESC, id DESC LIMIT 1)
              ORDER BY sap.activity_id`,
        ),
      );

  // --- Risk indicators on the step (F15) -----------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-008] The link to the step runs via the RISK,
  // not via a column of its own: a KRI is the early-warning signal of a risk
  // (`kri.risk_id`), and which risks hang off a step is stated by
  // `process_step_risk`. An additional column `kri.process_step_id` would be a
  // second assignment alongside an existing one — and the first application
  // that maintains only one of the two would leave the traffic light on the
  // wrong step.
  //
  // `hasThresholds` is computed here because only this one statement is
  // needed; the three thresholds themselves do not travel through the
  // response.
  const kris: KriRow[] =
    empty || !want("kri")
      ? []
      : rowsOf<KriRow>(
          await db.execute(
            sql`SELECT psr.process_step_id  AS "processStepId",
                       k.id,
                       k.name,
                       k.unit,
                       k.direction::text    AS "direction",
                       k.current_value::float8 AS "value",
                       k.current_alert_status::text AS "alertStatus",
                       k.trend::text        AS "trend",
                       ${TS("k.last_measured_at")} AS "measuredAt",
                       k.measurement_frequency::text AS "frequency",
                       (k.threshold_green IS NOT NULL
                        AND k.threshold_yellow IS NOT NULL
                        AND k.threshold_red IS NOT NULL) AS "hasThresholds",
                       k.risk_id            AS "riskId"
                FROM process_step_risk psr
                JOIN kri k ON k.risk_id = psr.risk_id
                          AND k.org_id = ${ctx.orgId}
                          AND k.deleted_at IS NULL
                WHERE psr.org_id = ${ctx.orgId}
                  AND psr.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY psr.process_step_id, k.name, k.id`,
          ),
        );

  // --- Incidents on the step (F14, migration 0454) -------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-004] `isOpen` is decided HERE, not in the
  // drawing layer: `incident_status` has seven stages, and which of them
  // counts as closed is a domain decision. It reads: the incident is closed
  // if `closed_at` is set AND the status is `closed`. Both conditions
  // together, because a status without a timestamp (and vice versa) occurs —
  // and such a contradiction counts as **open**. Missing data is no all-clear;
  // the same rule as in F1 for a risk without a control link
  // (STUFE2-A2-GRC.md §7.4).
  //
  // Closed incidents are delivered too, not filtered out: otherwise the step
  // where something happened in the spring looks like the one where nothing
  // ever happened. The limit is on time, not on status — an incident from
  // three years ago says little about today's process, and an unbounded list
  // turns the badge into a counter of company history.
  const incidents: IncidentRow[] =
    empty || !want("incident")
      ? []
      : rowsOf<IncidentRow>(
          await db.execute(
            sql`SELECT process_step_id AS "processStepId",
                       id,
                       title,
                       severity::text  AS "severity",
                       status::text    AS "status",
                       (closed_at IS NULL OR status <> 'closed') AS "isOpen",
                       ${TS("detected_at")} AS "detectedAt",
                       is_data_breach  AS "isDataBreach"
                FROM security_incident
                WHERE org_id = ${ctx.orgId}
                  AND deleted_at IS NULL
                  AND process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                  AND (closed_at IS NULL
                       OR closed_at > now() - interval '24 months')
                ORDER BY process_step_id, detected_at DESC, id`,
          ),
        );

  // --- Open measures on the step (F16, migration 0454) ---------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-005] Unlike the incidents, filtering happens
  // here: only the **open** ones are delivered. A completed measure is not an
  // event on the step but a task that is off the table — counting it in the
  // diagram would over time turn "three open measures" into "seventeen
  // measures", and the number would lose its meaning.
  //
  // `completed`, `obsolete` and `cancelled` are the three final states of
  // `work_item_status_generic`; `completed_at` covers the case where someone
  // dates the completion without setting the status.
  const workItems: WorkItemRow[] =
    empty || !want("work-item")
      ? []
      : rowsOf<WorkItemRow>(
          await db.execute(
            sql`SELECT wi.process_step_id AS "processStepId",
                       wi.id,
                       wi.name,
                       wi.status::text    AS "status",
                       wi.type_key        AS "typeKey",
                       ${TS("wi.due_date")} AS "dueAt",
                       u.name             AS "responsibleName"
                FROM work_item wi
                LEFT JOIN "user" u ON u.id = wi.responsible_id
                WHERE wi.org_id = ${ctx.orgId}
                  AND wi.deleted_at IS NULL
                  AND wi.completed_at IS NULL
                  AND wi.status NOT IN ('completed', 'obsolete', 'cancelled')
                  AND wi.process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY wi.process_step_id, wi.due_date NULLS LAST, wi.id`,
          ),
        );

  // --- DMN decisions ------------------------------------------------------
  const dmn: DmnRow[] =
    empty || !want("dmn")
      ? []
      : rowsOf<DmnRow>(
          await db.execute(
            sql`SELECT linked_process_step_id AS "processStepId", id, name
                FROM dmn_decision
                WHERE org_id = ${ctx.orgId}
                  AND deleted_at IS NULL
                  AND linked_process_step_id = ANY(${pgArray(stepIds, "uuid[]")})
                ORDER BY linked_process_step_id, id`,
          ),
        );

  // --- Roll-up of the called processes (§3.4/A5) ---------------------------
  //
  // The aggregate belongs on the server side: the client does not know the
  // other diagram. It is computed over the steps of the target process — risk
  // sum, highest score, the residual risk covered by at least one *effective*
  // control, and the open findings.
  const calledIds = want("call-activity")
    ? [
        ...new Set(
          steps
            .map((step) => step.calledProcessId)
            .filter((value): value is string => typeof value === "string"),
        ),
      ]
    : [];
  const calledProcesses: CalledProcessRow[] =
    calledIds.length === 0
      ? []
      : rowsOf<CalledProcessRow>(
          await db.execute(
            sql`WITH target_step AS (
                  SELECT ps.id, ps.process_id
                    FROM process_step ps
                   WHERE ps.org_id = ${ctx.orgId}
                     AND ps.deleted_at IS NULL
                     AND ps.process_id = ANY(${pgArray(calledIds, "uuid[]")})
                ),
                step_risk AS (
                  SELECT ts.process_id,
                         r.id   AS risk_id,
                         COALESCE(r.risk_score_residual, 0) AS score,
                         EXISTS (
                           SELECT 1
                             FROM risk_control rc
                             JOIN process_step_control psc
                               ON psc.control_id = rc.control_id
                              AND psc.process_step_id = ts.id
                             JOIN control c ON c.id = rc.control_id
                              AND c.deleted_at IS NULL
                              AND c.status = 'effective'
                            WHERE rc.risk_id = r.id AND rc.org_id = ${ctx.orgId}
                         ) AS covered
                    FROM target_step ts
                    JOIN process_step_risk psr ON psr.process_step_id = ts.id
                    JOIN risk r ON r.id = psr.risk_id AND r.deleted_at IS NULL
                ),
                risk_agg AS (
                  SELECT process_id,
                         COUNT(DISTINCT risk_id)::int AS risk_count,
                         COALESCE(MAX(score), 0)::int AS max_score,
                         COALESCE(SUM(score), 0)::int AS sum_score,
                         COALESCE(SUM(CASE WHEN covered THEN score ELSE 0 END), 0)::int
                           AS covered_score
                    FROM step_risk GROUP BY process_id
                ),
                finding_agg AS (
                  SELECT ts.process_id, COUNT(*)::int AS open_findings
                    FROM target_step ts
                    JOIN finding f ON f.process_step_id = ts.id
                     AND f.deleted_at IS NULL
                     AND f.status NOT IN ('closed', 'verified', 'remediated')
                   WHERE f.org_id = ${ctx.orgId}
                   GROUP BY ts.process_id
                )
                SELECT p.id                                  AS "processId",
                       p.name                                AS "name",
                       COALESCE(ra.risk_count, 0)            AS "riskCount",
                       COALESCE(ra.max_score, 0)             AS "maxResidualScore",
                       COALESCE(ra.sum_score, 0)             AS "residualScoreSum",
                       COALESCE(ra.covered_score, 0)         AS "coveredScoreSum",
                       COALESCE(fa.open_findings, 0)         AS "openFindings"
                  FROM process p
                  LEFT JOIN risk_agg ra ON ra.process_id = p.id
                  LEFT JOIN finding_agg fa ON fa.process_id = p.id
                 WHERE p.org_id = ${ctx.orgId} AND p.deleted_at IS NULL
                   AND p.id = ANY(${pgArray(calledIds, "uuid[]")})
                 ORDER BY p.id`,
          ),
        );

  const computedAt = new Date().toISOString();
  const payload = buildDiagramOverlay(
    {
      steps,
      risks,
      controls,
      riskControls,
      findings,
      assets,
      roles,
      comments,
      frameworks,
      simulation,
      dmn,
      calledProcesses,
      kris,
      incidents,
      workItems,
      lanes,
      laneRatios,
      laneRoles,
      raci,
      sodRules,
      ropa,
      dataCategories,
      recipients,
      bia,
      documents,
      conformanceElements,
      conformanceSummary,
      transitions,
    },
    {
      computedAt,
      processId,
      processName: proc.name ?? undefined,
      versionId,
      // Short enough for a control change to reach the diagram, long enough
      // that zooming and view switches do not query the endpoint again.
      ttlSeconds: 60,
      // The outage simulation is a choice of the viewer. It is only passed
      // through if the caller names it — otherwise no `diagram.outage`, and
      // the layer stays silent.
      outage: parsed.data.outage
        ? {
            assetId: parsed.data.outage,
            ...(parsed.data.outageElapsed !== undefined
              ? { elapsedMinutes: parsed.data.outageElapsed }
              : {}),
          }
        : undefined,
      // [ARCTOS-FULL-2026-08-31 · OP-016] No selection, no
      // `diagram.framework` — then `summarizeFramework` computes nothing and
      // the header stays silent, instead of showing a coverage level across
      // "all frameworks together" that no auditor has ever asked for.
      framework: frameworkSelection
        ? {
            frameworkId: frameworkSelection,
            ...(frameworkName ? { frameworkName } : {}),
          }
        : undefined,
    },
  );

  return Response.json(
    { data: payload },
    {
      headers: {
        // Private: the response is RLS-filtered and therefore user-specific.
        "Cache-Control": "private, max-age=60",
      },
    },
  );
});
