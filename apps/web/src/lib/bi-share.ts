// [OP-357] Share links of BI reports, server side.
//
// The routes under /api/v1/bi-reports/shares returned the stored row as is,
// including the password (stored in plain text until OP-357) and a token
// that led nowhere. They now return this shape: whether there is a password,
// never its hash, and the link the token opens
// (/portal/bi-share/:token, served by /api/v1/portal/bi-share/:token).

import type { biSharedDashboard } from "@grc/db";
import { getBaseUrl } from "@/lib/base-url";

type ShareRow = typeof biSharedDashboard.$inferSelect;

export function publicBiShare(row: ShareRow) {
  const { passwordHash, ...rest } = row;
  return {
    ...rest,
    hasPassword: passwordHash !== null,
    shareUrl: `${getBaseUrl()}/portal/bi-share/${row.shareToken}`,
  };
}
