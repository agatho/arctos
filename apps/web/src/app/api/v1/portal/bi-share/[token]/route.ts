// POST /api/v1/portal/bi-share/:token — the report behind a share link
//
// [OP-357] POST /api/v1/bi-reports/shares created a token, and nothing read
// it: the link led nowhere. This route is what the link opens (through the
// page /portal/bi-share/:token). It is public — the opaque 96-character
// token is the credential, like every route under /api/v1/portal — and
// rate-limited with the portal bucket (lib/rate-limit.ts).
//
// Answers:
//   404 share_not_found    unknown token, or the link was deactivated
//   410 share_expired      expires_at has passed
//   401 password_required  the link has a password and none was sent
//   401 password_invalid   the password does not match the stored hash
//   422 report_unavailable the report cannot be rendered (a saved query is
//                          broken); the reason is not shown to an anonymous
//                          visitor
//   200 { data }           the report: name, description and the widgets
//                          with their rows (format "json"), or the PDF
//                          (format "pdf")
//
// POST, not GET: the password travels in the body, never in a URL that
// lands in proxy and browser logs.
//
// The token is resolved by a SECURITY DEFINER function (migration 0544)
// because no organisation context exists before it; everything after runs
// in the organisation the token belongs to, under RLS, and the saved
// queries run demoted to grc_app, read-only (packages/reporting/src/bi-report.ts).
// The link is view-only whatever its access level: nothing here writes to
// the report.

import { db, biSharedDashboard, runWithRequestContext } from "@grc/db";
import { resolveBiShareToken } from "@grc/auth/anonymous-token";
import { verifyPassword } from "@grc/auth";
import { openBiShareSchema } from "@grc/shared";
import {
  BiReportRenderError,
  loadBiReportContent,
  renderBiReport,
  type BiReportContent,
} from "@grc/reporting";
import { eq, sql } from "drizzle-orm";
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";

interface RouteParams {
  params: Promise<{ token: string }>;
}

function refuse(status: number, code: string, error: string): Response {
  return Response.json({ error, code }, { status });
}

function fileName(name: string, extension: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "report";
  return `${base}.${extension}`;
}

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;
  let raw: unknown = {};
  try {
    raw = await req.json();
  } catch {
    raw = {};
  }
  const body = openBiShareSchema.parse(raw ?? {});

  const share =
    token && token.length >= 32 ? await resolveBiShareToken(token) : null;
  if (!share || !share.isActive) {
    return refuse(404, "share_not_found", "Share link not found");
  }
  if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) {
    return refuse(410, "share_expired", "Share link has expired");
  }
  if (share.passwordHash) {
    if (!body.password) {
      return refuse(401, "password_required", "Password required");
    }
    if (!(await verifyPassword(body.password, share.passwordHash))) {
      return refuse(401, "password_invalid", "Password is not correct");
    }
  }

  return runWithRequestContext({ orgId: share.orgId, userId: "" }, async () => {
    let content: BiReportContent;
    try {
      content = await loadBiReportContent(share.orgId, share.reportId);
    } catch (err) {
      if (err instanceof BiReportRenderError) {
        log.warn("[portal/bi-share] report cannot be rendered", {
          shareId: share.id,
          reason: err.message,
        });
        return refuse(422, "report_unavailable", "The report cannot be shown");
      }
      throw err;
    }

    await db
      .update(biSharedDashboard)
      .set({
        viewCount: sql`${biSharedDashboard.viewCount} + 1`,
        lastViewedAt: new Date(),
      })
      .where(eq(biSharedDashboard.id, share.id));

    if (body.format === "pdf") {
      const file = await renderBiReport(content, "pdf");
      return new Response(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": file.contentType,
          "Content-Disposition": `attachment; filename="${fileName(content.name, file.extension)}"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return Response.json(
      {
        data: {
          name: content.name,
          description: content.description,
          generatedAt: content.generatedAt,
          widgets: content.widgets.map((w) => ({
            id: w.id,
            widgetType: w.widgetType,
            title: w.title,
            text: typeof w.config.text === "string" ? w.config.text : null,
            columns: w.columns,
            rows: w.rows,
          })),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
});
