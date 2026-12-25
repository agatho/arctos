// Sprint 82: Marketplace Security Scanner Worker
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S10-15, S10-09]
//
// The job used to read:
//
//     // In production: run static analysis, dependency scan, malware check
//     // For now: auto-pass with no findings
//     const passed = true;
//
// and then set `scan_status: "passed"` with `criticalCount: 0`,
// `highCount: 0`, `mediumCount: 0`, `lowCount: 0`. Every plugin submitted
// to the marketplace passed its security review without any code being
// examined — the gate that is supposed to stop a malicious plugin was an
// unconditional approval. From WP9 until OP-427 every scan was set to
// `failed` instead.
//
// [OP-427] A pending scan is claimed atomically (S10-09), then the
// version's package is checked by @grc/shared/lib/marketplace-package-scan:
// declared URL, size and SHA-256, a capped download through the SSRF guard,
// size and checksum comparison and a ClamAV scan. The findings and counts
// are stored with the scan; the status follows from them (critical or high
// → failed, medium → warning, none → passed). Static code analysis and a
// dependency scan are not part of it: the marketplace defines no package
// format to unpack. Publishing a listing requires a scan that did not fail
// (listings/[id]/status).

import { db, marketplaceSecurityScan, marketplaceVersion } from "@grc/db";
import { eq } from "drizzle-orm";
import { scanMarketplacePackage } from "@grc/shared/lib/marketplace-package-scan";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { claimRow, createRunReport } from "../lib/job-runtime";

export const processMarketplaceSecurityScanner = withCronInstrumentation(
  "marketplace-security-scanner",
  async (): Promise<{
    scansProcessed: number;
    scansBlocked: number;
    ok: boolean;
    failed: number;
    errors: string[];
  }> => {
    const report = createRunReport("marketplace-security-scanner");
    const pendingScans = await db
      .select({
        id: marketplaceSecurityScan.id,
        versionId: marketplaceSecurityScan.versionId,
      })
      .from(marketplaceSecurityScan)
      .where(eq(marketplaceSecurityScan.scanStatus, "pending"))
      .limit(50);

    let scansBlocked = 0;

    for (const scan of pendingScans) {
      try {
        // Guarded claim: only the worker that flips pending → scanning
        // proceeds. Two workers (scale-out, rolling deploy) or a retried
        // HTTP call can no longer both process the same submission.
        const claimed = await claimRow({
          table: "marketplace_security_scan",
          id: scan.id,
          statusColumn: "scan_status",
          expectedStatus: "pending",
          nextStatus: "scanning",
          touchColumns: ["started_at"],
        });
        if (!claimed) continue;

        const [version] = await db
          .select({
            packageUrl: marketplaceVersion.packageUrl,
            packageSize: marketplaceVersion.packageSize,
            checksumSha256: marketplaceVersion.checksumSha256,
          })
          .from(marketplaceVersion)
          .where(eq(marketplaceVersion.id, scan.versionId));

        const result = version ? await scanMarketplacePackage(version) : null;
        if (!result || result.status === "failed") scansBlocked++;

        await db
          .update(marketplaceSecurityScan)
          .set({
            scanStatus: result ? result.status : "failed",
            scanEngine: result ? result.engine : "builtin-integrity",
            findingsJson: result
              ? result.findings
              : [
                  {
                    severity: "critical",
                    code: "no_version",
                    message: "the scanned version no longer exists",
                  },
                ],
            criticalCount: result ? result.counts.critical : 1,
            highCount: result ? result.counts.high : 0,
            mediumCount: result ? result.counts.medium : 0,
            lowCount: result ? result.counts.low : 0,
            completedAt: new Date(),
          })
          .where(eq(marketplaceSecurityScan.id, scan.id));
      } catch (err) {
        // A scan that broke off is not left in "scanning" for ever.
        await db
          .update(marketplaceSecurityScan)
          .set({ scanStatus: "failed", completedAt: new Date() })
          .where(eq(marketplaceSecurityScan.id, scan.id))
          .catch(() => undefined);
        scansBlocked++;
        report.fail(`scan ${scan.id}`, err);
      }
    }

    return report.toResult({
      scansProcessed: pendingScans.length,
      scansBlocked,
    });
  },
);
