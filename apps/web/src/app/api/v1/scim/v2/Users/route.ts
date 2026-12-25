// ════════════════════════════════════════════════════════════════════
// [ARCTOS-FULL-2026-08-31 · OP-083] Org context for the SCIM endpoints
// ════════════════════════════════════════════════════════════════════
//
// SCIM authenticates with a machine token, not with a session. There was
// therefore never a request context here, and every query ran over the
// context-less base pool. That had two consequences, and the second is the
// more serious one:
//
//   * For reads the endpoint was dead: the JOIN on `user_organization_role`
//     hit NO row under `grc_app` (org-scoped policy, no org GUC). Measured
//     on a freshly migrated database: 0 instead of 1 user. So SCIM never
//     listed anyone, and the deprovisioning of leavers — the actual purpose
//     of the interface — came to nothing.
//   * On `user`, until migration 0456, the policy carried a context-less
//     disjunction. This path therefore saw the user directory of ALL
//     tenants (measured 36 rows with password hashes versus 1).
//
// Every handler now runs in `runWithRequestContext`: its own reserved
// connection, `app.current_org_id` set to the org OF THE TOKEN, and the
// global `db` proxy points at it for the duration of the call. `userId: ""`
// is the established form for machine contexts (portal/*, wb mailbox): SCIM
// acts as a service, not as a person, and the audit trigger accordingly
// records no actor instead of an invented one.

import {
  db,
  user,
  userOrganizationRole,
  scimSyncLog,
  runWithRequestContext,
} from "@grc/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { validateScimToken } from "@grc/auth/scim";
import {
  scimToArctosUser,
  arctosToScimUser,
  buildScimListResponse,
  buildScimError,
} from "@grc/auth/scim";
import { parseScimFilter } from "@grc/auth/scim";
import { getBaseUrl } from "@/lib/base-url";
import { scimCreateUserSchema } from "@grc/shared";
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079/OP-084] See
// `apps/web/src/lib/api-scim.ts`: `withErrorHandler` would be wrong here,
// because it normalises to `application/problem+json` and a SCIM provisioner
// expects `application/scim+json`. The SCIM wrapper does the same job in the
// right form.
import { scimResponse, scimError, withScimErrorHandler } from "@/lib/api-scim";

// GET /api/v1/scim/v2/Users — List users (SCIM)
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Row shape of the raw
// SCIM query, named from its SELECT list.
type ScimUserRow = {
  id: string;
  email: string;
  // `user.name`, `user.is_active`, `created_at` and `updated_at` are NOT
  // NULL in `packages/db/src/schema/platform.ts`; only `external_id` is not.
  name: string;
  external_id: string | null;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
};

export const GET = withScimErrorHandler(async function GET(req: Request) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const url = new URL(req.url);
      const startIndex = Math.max(
        1,
        parseInt(url.searchParams.get("startIndex") ?? "1", 10),
      );
      const count = Math.min(
        100,
        Math.max(1, parseInt(url.searchParams.get("count") ?? "100", 10)),
      );
      const filterStr = url.searchParams.get("filter");

      const baseUrl = getBaseUrl();

      // Build filter conditions
      let filterCondition = sql`1=1`;
      if (filterStr) {
        const filter = parseScimFilter(filterStr);
        if (filter) {
          if (
            filter.attribute === "userName" ||
            filter.attribute === "emails.value"
          ) {
            if (filter.operator === "eq") {
              filterCondition = sql`u.email = ${filter.value}`;
            } else if (filter.operator === "co") {
              filterCondition = sql`u.email ILIKE ${"%" + filter.value + "%"}`;
            } else if (filter.operator === "sw") {
              filterCondition = sql`u.email ILIKE ${filter.value + "%"}`;
            }
          } else if (
            filter.attribute === "externalId" &&
            filter.operator === "eq"
          ) {
            filterCondition = sql`u.external_id = ${filter.value}`;
          }
        }
      }

      const items = await db.execute(sql`
    SELECT u.id, u.email, u.name, u.external_id, u.is_active,
           u.created_at, u.updated_at
    FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
      AND ${filterCondition}
    ORDER BY u.created_at
    LIMIT ${count} OFFSET ${startIndex - 1}
  `);

      const [{ total }] = await db.execute<{ total: number }>(sql`
    SELECT count(DISTINCT u.id)::int AS total
    FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
      AND ${filterCondition}
  `);

      const resources = (items as unknown as ScimUserRow[]).map((row) =>
        arctosToScimUser(
          {
            id: row.id,
            email: row.email,
            name: row.name,
            externalId: row.external_id,
            isActive: row.is_active,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          },
          `${baseUrl}/api/v1`,
        ),
      );

      return scimResponse(
        buildScimListResponse(resources, total, startIndex, count),
      );
    },
  );
}, "GET /api/v1/scim/v2/Users");

// POST /api/v1/scim/v2/Users — Create user (SCIM)
export const POST = withScimErrorHandler(async function POST(req: Request) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const body = await req.json();
      const parsed = scimCreateUserSchema.safeParse(body);
      if (!parsed.success) {
        return scimResponse(
          buildScimError(`Invalid SCIM payload: ${parsed.error.message}`, 400),
          400,
        );
      }

      const baseUrl = getBaseUrl();

      try {
        // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] This used to say
        // `parsed.data as any`. The assertion hid a real difference in
        // shape: `scimCreateUserSchema` has `emails` as optional and
        // `type`/`primary` per entry as optional, while `ScimUser` requires
        // both. Instead of switching the check off, the gap is closed here —
        // with the defaults from RFC 7643 §2.4 (`primary` missing = false)
        // and without inventing a `type`.
        const arctosUser = scimToArctosUser({
          ...parsed.data,
          emails: (parsed.data.emails ?? []).map((e) => ({
            value: e.value,
            type: e.type ?? "",
            primary: e.primary === true,
          })),
          groups: parsed.data.groups?.map((g) => ({
            value: g.value,
            display: g.display ?? "",
          })),
        });

        // Check if user already exists
        const [existing] = await db
          .select()
          .from(user)
          .where(and(eq(user.email, arctosUser.email), isNull(user.deletedAt)));

        if (existing) {
          // Check if already in this org
          const [existingRole] = await db
            .select()
            .from(userOrganizationRole)
            .where(
              and(
                eq(userOrganizationRole.userId, existing.id),
                eq(userOrganizationRole.orgId, authCtx.orgId),
                isNull(userOrganizationRole.deletedAt),
              ),
            );

          if (existingRole) {
            return scimResponse(
              buildScimError("User already exists in this organization", 409),
              409,
            );
          }

          // Add to org with default viewer role
          await db.insert(userOrganizationRole).values({
            userId: existing.id,
            orgId: authCtx.orgId,
            role: "viewer",
          });

          // Update identity provider
          await db.execute(sql`
        UPDATE "user" SET
          identity_provider = 'scim',
          external_id = ${arctosUser.externalId ?? null},
          last_synced_at = now()
        WHERE id = ${existing.id}
      `);

          // Log sync
          await db.insert(scimSyncLog).values({
            orgId: authCtx.orgId,
            action: "create",
            status: "success",
            scimResourceId: existing.id,
            userId: existing.id,
            userEmail: arctosUser.email,
            requestPayload: body,
            tokenId: authCtx.tokenId,
          });

          const scimUser = arctosToScimUser(
            {
              ...existing,
              externalId: arctosUser.externalId,
              isActive: true,
              createdAt: existing.createdAt,
              updatedAt: existing.updatedAt,
            },
            `${baseUrl}/api/v1`,
          );

          return scimResponse(scimUser, 201);
        }

        // Create new user
        const [created] = await db
          .insert(user)
          .values({
            email: arctosUser.email,
            name: arctosUser.name,
            emailVerified: new Date(),
            isActive: arctosUser.isActive,
            language: "de",
            identityProvider: "scim",
            externalId: arctosUser.externalId,
            lastSyncedAt: new Date(),
          })
          .returning();

        // Assign default role
        await db.insert(userOrganizationRole).values({
          userId: created.id,
          orgId: authCtx.orgId,
          role: "viewer",
        });

        // Log sync
        await db.insert(scimSyncLog).values({
          orgId: authCtx.orgId,
          action: "create",
          status: "success",
          scimResourceId: created.id,
          userId: created.id,
          userEmail: arctosUser.email,
          requestPayload: body,
          tokenId: authCtx.tokenId,
        });

        const scimUser = arctosToScimUser(
          {
            id: created.id,
            email: created.email,
            name: created.name,
            externalId: created.externalId,
            isActive: created.isActive,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          },
          `${baseUrl}/api/v1`,
        );

        return scimResponse(scimUser, 201);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "SCIM user creation failed";

        await db.insert(scimSyncLog).values({
          orgId: authCtx.orgId,
          action: "create",
          status: "error",
          userEmail: parsed.data.userName,
          errorMessage: message,
          requestPayload: body,
          tokenId: authCtx.tokenId,
        });

        // [Wave 4b-7 · OP-079] This used to be `buildScimError(message, 500)`
        // — the driver text verbatim. The most frequent error at this point
        // is the GLOBAL uniqueness `user_email_unique`: the pre-check above
        // reads under RLS and does not see a person from ANOTHER
        // organisation, the INSERT does. Measured on 2026-09-04 against
        // `grc_v4c`: message `duplicate key value violates unique
        // constraint "user_email_unique"`, detail `Key (email)=(ciso@…)
        // already exists.` — the response was thus an existence oracle
        // across tenant boundaries. `scim_sync_log.error_message` keeps the
        // full text; it is org-bound and exists for exactly that purpose.
        //
        // 409 instead of 500 for the uniqueness case: RFC 7644 §3.3 mandates
        // `uniqueness` for "resource already exists", and a SCIM provisioner
        // treats 409 as final instead of retrying it forever.
        const code = (err as { code?: string }).code;
        if (code === "23505") {
          return scimError(
            "A user with this userName already exists.",
            409,
            "uniqueness",
          );
        }
        throw err;
      }
    },
  );
}, "POST /api/v1/scim/v2/Users");
