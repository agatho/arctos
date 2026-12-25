// POST /api/v1/bcms/crisis/[id]/notify — alert a contact tree for a crisis
// GET  /api/v1/bcms/crisis/[id]/notify — the crisis communication log
//
// [OP-353] Until 2026-10-20 nothing wrote crisis_communication_log: the
// contact trees could be built but not triggered, and the crisis transition
// counted communications as a fixed 0. This route triggers a tree.
//
// What it does per member of the tree and requested channel:
//   * in_app — a notification for the member's platform user, and a log row
//     `delivered`. A member without a platform user gets a `failed` row that
//     says so.
//   * email, sms — no delivery path for crisis alerts exists in this build,
//     so the row is `failed` with that reason. The attempt is documented and
//     nothing claims a message went out.
//
// The log is append-only (trigger prevent_ccl_update), so every row is
// written once, with its final status.
import {
  db,
  crisisScenario,
  crisisContactTree,
  crisisContactNode,
  crisisCommunicationLog,
  notification,
} from "@grc/db";
import { triggerNotificationSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, desc, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

// The crisis comes from the path, not from the body.
const bodySchema = triggerNotificationSchema.omit({ crisisId: true });

const UNSUPPORTED_CHANNEL_REASON = (channel: string) =>
  `Channel '${channel}' is not supported for crisis alerts in this build; only in_app is delivered.`;

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id: crisisId } = await params;

  const body = bodySchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [crisis] = await db
    .select({ id: crisisScenario.id, name: crisisScenario.name })
    .from(crisisScenario)
    .where(
      and(eq(crisisScenario.id, crisisId), eq(crisisScenario.orgId, ctx.orgId)),
    );
  if (!crisis) {
    return Response.json(
      { error: "Crisis scenario not found" },
      { status: 404 },
    );
  }

  const [tree] = await db
    .select({ id: crisisContactTree.id, isActive: crisisContactTree.isActive })
    .from(crisisContactTree)
    .where(
      and(
        eq(crisisContactTree.id, body.data.treeId),
        eq(crisisContactTree.orgId, ctx.orgId),
      ),
    );
  if (!tree) {
    return Response.json({ error: "Contact tree not found" }, { status: 404 });
  }
  if (!tree.isActive) {
    return Response.json(
      { error: "Contact tree is not active" },
      { status: 409 },
    );
  }

  const nodes = await db
    .select()
    .from(crisisContactNode)
    .where(eq(crisisContactNode.treeId, tree.id))
    .orderBy(asc(crisisContactNode.sortOrder), asc(crisisContactNode.id));
  if (nodes.length === 0) {
    return Response.json(
      { error: "Contact tree has no members" },
      { status: 422 },
    );
  }

  const message =
    body.data.customMessage?.trim() || `Crisis alert: ${crisis.name}`;
  const channels = [...new Set(body.data.channels)];

  const rows = await withAuditContext(ctx, async (tx) => {
    const written = [];
    for (const node of nodes) {
      for (const channel of channels) {
        const now = new Date();
        let status: "delivered" | "failed";
        let failureReason: string | null = null;
        let recipientContact: string | null = null;

        if (channel === "in_app") {
          if (node.userId) {
            await tx.insert(notification).values({
              userId: node.userId,
              orgId: ctx.orgId,
              type: "escalation",
              entityType: "crisis_scenario",
              entityId: crisisId,
              title: `Crisis alert: ${crisis.name}`,
              message,
              channel: "in_app",
              // [OP-450] Resolved in the reader's language (app list).
              templateData: body.data.customMessage?.trim()
                ? {
                    bodyKey: "crisis_alert",
                    bodyParams: {
                      crisisName: crisis.name,
                      customMessage: body.data.customMessage.trim(),
                    },
                  }
                : {
                    bodyKey: "crisis_alert_default",
                    bodyParams: { crisisName: crisis.name },
                  },
            });
            status = "delivered";
          } else {
            status = "failed";
            failureReason = "Contact has no platform user to notify in app.";
          }
        } else {
          status = "failed";
          failureReason = UNSUPPORTED_CHANNEL_REASON(channel);
          recipientContact = channel === "email" ? node.email : node.phone;
        }

        const [row] = await tx
          .insert(crisisCommunicationLog)
          .values({
            orgId: ctx.orgId,
            crisisId,
            treeId: tree.id,
            nodeId: node.id,
            channel,
            messageTemplateKey: body.data.messageTemplateKey ?? null,
            messageContent: message,
            recipientName: node.name ?? node.roleTitle,
            recipientContact,
            sentAt: now,
            deliveredAt: status === "delivered" ? now : null,
            status,
            failureReason,
          })
          .returning();
        written.push(row);
      }
    }
    return written;
  });

  const delivered = rows.filter((r) => r.status === "delivered").length;
  return Response.json(
    {
      data: rows,
      summary: {
        attempted: rows.length,
        delivered,
        failed: rows.length - delivered,
      },
    },
    { status: 201 },
  );
});

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id: crisisId } = await params;

  const rows = await db
    .select()
    .from(crisisCommunicationLog)
    .where(
      and(
        eq(crisisCommunicationLog.crisisId, crisisId),
        eq(crisisCommunicationLog.orgId, ctx.orgId),
      ),
    )
    .orderBy(desc(crisisCommunicationLog.sentAt));
  return Response.json({ data: rows });
});
