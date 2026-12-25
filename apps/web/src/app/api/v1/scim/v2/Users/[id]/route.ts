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

import { db, user, scimSyncLog, runWithRequestContext } from "@grc/db";
import { eq, sql } from "drizzle-orm";
import { validateScimToken } from "@grc/auth/scim";
import { arctosToScimUser, buildScimError } from "@grc/auth/scim";
import { scimPatchOpSchema, scimReplaceUserSchema } from "@grc/shared";
import { getBaseUrl } from "@/lib/base-url";
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079/OP-084] None of the four
// handlers in this file had a `try`. An identifier that is not a UUID —
// the normal case when connecting a new directory, because the provisioner
// first sends its OWN identifier — hit `u.id = $1` against a `uuid` column
// in the first query and produced `invalid input syntax for type uuid`.
// Without an error path, Next.js answered with 500 and an EMPTY body; the
// provisioner logged "unknown error" and retried. The SCIM wrapper turns
// this into a 400 with a reason. See `apps/web/src/lib/api-scim.ts`, also
// for why `withErrorHandler` is not used here.
import { scimResponse, withScimErrorHandler } from "@/lib/api-scim";

// GET /api/v1/scim/v2/Users/:id — Get single user
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Row shapes of the raw
// SCIM queries, named from their SELECT lists.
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

export const GET = withScimErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const { id } = await params;
      const baseUrl = getBaseUrl();

      // Verify user belongs to org
      const result = await db.execute(sql`
    SELECT u.id, u.email, u.name, u.external_id, u.is_active,
           u.created_at, u.updated_at
    FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE u.id = ${id}
      AND uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
    LIMIT 1
  `);

      const row = (result as unknown as ScimUserRow[])[0];
      if (!row) {
        return scimResponse(buildScimError("User not found", 404), 404);
      }

      return scimResponse(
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
    },
  );
}, "GET /api/v1/scim/v2/Users/[id]");

// PUT /api/v1/scim/v2/Users/:id — Replace user
export const PUT = withScimErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const { id } = await params;
      const body = await req.json();
      const parsed = scimReplaceUserSchema.safeParse(body);
      if (!parsed.success) {
        return scimResponse(
          buildScimError(`Invalid SCIM payload: ${parsed.error.message}`, 400),
          400,
        );
      }

      const baseUrl = getBaseUrl();

      // Verify user belongs to org
      const [existing] = (await db.execute(sql`
    SELECT u.id FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE u.id = ${id}
      AND uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
    LIMIT 1
  `)) as unknown as Array<Partial<ScimUserRow> & { id: string }>;

      if (!existing) {
        return scimResponse(buildScimError("User not found", 404), 404);
      }

      const name =
        `${parsed.data.name.givenName} ${parsed.data.name.familyName}`.trim();

      await db.execute(sql`
    UPDATE "user" SET
      email = ${parsed.data.userName.toLowerCase()},
      name = ${name},
      external_id = ${parsed.data.externalId ?? null},
      is_active = ${parsed.data.active ?? true},
      identity_provider = 'scim',
      last_synced_at = now(),
      updated_at = now()
    WHERE id = ${id}
  `);

      await db.insert(scimSyncLog).values({
        orgId: authCtx.orgId,
        action: "update",
        status: "success",
        scimResourceId: id,
        userId: id,
        userEmail: parsed.data.userName,
        requestPayload: body,
        tokenId: authCtx.tokenId,
      });

      // Fetch updated user
      const [updated] = await db.select().from(user).where(eq(user.id, id));

      return scimResponse(
        arctosToScimUser(
          {
            id: updated.id,
            email: updated.email,
            name: updated.name,
            externalId: updated.externalId,
            isActive: updated.isActive,
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
          },
          `${baseUrl}/api/v1`,
        ),
      );
    },
  );
}, "PUT /api/v1/scim/v2/Users/[id]");

// PATCH /api/v1/scim/v2/Users/:id — Partial update (PatchOp)
export const PATCH = withScimErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const { id } = await params;
      const body = await req.json();
      const parsed = scimPatchOpSchema.safeParse(body);
      if (!parsed.success) {
        return scimResponse(
          buildScimError(`Invalid PatchOp: ${parsed.error.message}`, 400),
          400,
        );
      }

      const baseUrl = getBaseUrl();

      // Verify user belongs to org
      const [existing] = (await db.execute(sql`
    SELECT u.id, u.email, u.name FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE u.id = ${id}
      AND uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
    LIMIT 1
  `)) as unknown as Array<Partial<ScimUserRow> & { id: string }>;

      if (!existing) {
        return scimResponse(buildScimError("User not found", 404), 404);
      }

      let action: "update" | "deactivate" | "reactivate" = "update";

      // Process operations
      for (const op of parsed.data.Operations) {
        if (op.op === "replace") {
          if (op.path === "active") {
            const isActive = op.value === true || op.value === "true";
            await db.execute(sql`
          UPDATE "user" SET is_active = ${isActive}, updated_at = now(), last_synced_at = now()
          WHERE id = ${id}
        `);
            action = isActive ? "reactivate" : "deactivate";
          } else if (
            op.path === "name.givenName" ||
            op.path === "name.familyName"
          ) {
            // For name updates, fetch current name and update the relevant part
            const [current] = await db
              .select({ name: user.name })
              .from(user)
              .where(eq(user.id, id));
            const parts = (current?.name ?? "").split(" ");
            if (op.path === "name.givenName") {
              parts[0] = String(op.value);
            } else {
              parts[parts.length > 1 ? parts.length - 1 : 1] = String(op.value);
            }
            await db.execute(sql`
          UPDATE "user" SET name = ${parts.join(" ")}, updated_at = now(), last_synced_at = now()
          WHERE id = ${id}
        `);
          } else if (
            op.path === "userName" ||
            op.path === 'emails[type eq "work"].value'
          ) {
            await db.execute(sql`
          UPDATE "user" SET email = ${String(op.value).toLowerCase()}, updated_at = now(), last_synced_at = now()
          WHERE id = ${id}
        `);
          } else if (op.path === "externalId") {
            await db.execute(sql`
          UPDATE "user" SET external_id = ${String(op.value)}, updated_at = now(), last_synced_at = now()
          WHERE id = ${id}
        `);
          }
        }
      }

      await db.insert(scimSyncLog).values({
        orgId: authCtx.orgId,
        action,
        status: "success",
        scimResourceId: id,
        userId: id,
        userEmail: existing.email,
        requestPayload: body,
        tokenId: authCtx.tokenId,
      });

      // Fetch updated user
      const [updated] = await db.select().from(user).where(eq(user.id, id));

      return scimResponse(
        arctosToScimUser(
          {
            id: updated.id,
            email: updated.email,
            name: updated.name,
            externalId: updated.externalId,
            isActive: updated.isActive,
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
          },
          `${baseUrl}/api/v1`,
        ),
      );
    },
  );
}, "PATCH /api/v1/scim/v2/Users/[id]");

// DELETE /api/v1/scim/v2/Users/:id — Deactivate user (soft-delete, NOT hard delete)
export const DELETE = withScimErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }

  // [ARCTOS-FULL-2026-08-31 · OP-083] Org context from the machine token — see file header.
  return runWithRequestContext(
    { orgId: authCtx.orgId, userId: "" },
    async () => {
      const { id } = await params;

      // Verify user belongs to org
      const [existing] = (await db.execute(sql`
    SELECT u.id, u.email FROM "user" u
    JOIN user_organization_role uor ON uor.user_id = u.id
    WHERE u.id = ${id}
      AND uor.org_id = ${authCtx.orgId}
      AND uor.deleted_at IS NULL
      AND u.deleted_at IS NULL
    LIMIT 1
  `)) as unknown as Array<Partial<ScimUserRow> & { id: string }>;

      if (!existing) {
        return scimResponse(buildScimError("User not found", 404), 404);
      }

      // Soft-delete: deactivate user, do NOT hard delete
      await db.execute(sql`
    UPDATE "user" SET is_active = false, updated_at = now(), last_synced_at = now()
    WHERE id = ${id}
  `);

      await db.insert(scimSyncLog).values({
        orgId: authCtx.orgId,
        action: "deactivate",
        status: "success",
        scimResourceId: id,
        userId: id,
        userEmail: existing.email,
        tokenId: authCtx.tokenId,
      });

      return new Response(null, { status: 204 });
    },
  );
}, "DELETE /api/v1/scim/v2/Users/[id]");
