// [OP-483] Server helpers of the CCM connector routes
// (/api/v1/ics/ccm/connectors/**).

import { db, ccmConnector, control } from "@grc/db";
import { checkOutboundUrl, type CCMConnector } from "@grc/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";

/** Roles that manage connectors — the 1st line owns its monitoring. */
export const CCM_MANAGE_ROLES = ["admin", "control_owner", "ciso"] as const;

type ConnectorRow = typeof ccmConnector.$inferSelect;

/**
 * The connector as the API answers it. The sealed credential never leaves
 * the server: `hasCredential` says whether one is stored. (GET answered
 * "***", and POST returned the credential as sent.)
 */
export function toCcmConnectorView(row: ConnectorRow): CCMConnector {
  const config = (row.config ?? {}) as {
    url?: unknown;
    authHeaderName?: unknown;
  };
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    connectorType: "custom_api",
    config: {
      url: typeof config.url === "string" ? config.url : "",
      ...(typeof config.authHeaderName === "string"
        ? { authHeaderName: config.authHeaderName }
        : {}),
    },
    hasCredential: Boolean(row.credentialRef),
    targetControlIds: Array.isArray(row.targetControlIds)
      ? (row.targetControlIds as string[])
      : [],
    schedule: row.schedule as CCMConnector["schedule"],
    evaluationRules: Array.isArray(row.evaluationRules)
      ? (row.evaluationRules as CCMConnector["evaluationRules"])
      : [],
    isActive: row.isActive,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastRunStatus: row.lastRunStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Refusal text for a URL the SSRF guard will not request, else null. */
export function ccmUrlRefusal(url: string): string | null {
  const check = checkOutboundUrl(url, {
    requireHttps: true,
    purpose: "continuous control monitoring",
  });
  return check.ok ? null : check.reason;
}

/** Target control ids that are not live controls of the organisation. */
export async function unknownCcmTargets(
  orgId: string,
  ids: string[],
): Promise<string[]> {
  const found = await db
    .select({ id: control.id })
    .from(control)
    .where(
      and(
        eq(control.orgId, orgId),
        inArray(control.id, ids),
        isNull(control.deletedAt),
      ),
    );
  const known = new Set(found.map((c) => c.id));
  return ids.filter((id) => !known.has(id));
}
