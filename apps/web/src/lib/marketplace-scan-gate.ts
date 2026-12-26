import { db, marketplaceSecurityScan } from "@grc/db";
import { and, desc, eq } from "drizzle-orm";

// [OP-427] A version may be approved, and a listing published, only when the
// newest security scan of that version did not fail. Returns the reason that
// blocks it, or null when nothing does.
export async function versionScanBlocker(
  orgId: string,
  version: { id: string; version: string },
): Promise<string | null> {
  const [scan] = await db
    .select({ status: marketplaceSecurityScan.scanStatus })
    .from(marketplaceSecurityScan)
    .where(
      and(
        eq(marketplaceSecurityScan.versionId, version.id),
        eq(marketplaceSecurityScan.orgId, orgId),
      ),
    )
    .orderBy(desc(marketplaceSecurityScan.createdAt))
    .limit(1);
  if (!scan) {
    return `Version ${version.version} has no security scan; request one first`;
  }
  if (scan.status === "passed" || scan.status === "warning") return null;
  if (scan.status === "failed") {
    return `The security scan of version ${version.version} failed`;
  }
  return `The security scan of version ${version.version} has not finished`;
}
