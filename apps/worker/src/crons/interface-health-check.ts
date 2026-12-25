// Sprint 37: Interface Health Check Worker
// Runs every 15 minutes — checks health_check_url for all interfaces

import { db, applicationInterface } from "@grc/db";
import { isNotNull, eq } from "drizzle-orm";
import {
  checkResolvedHostIsPublic,
  fetchResolvedHost,
  type ResolvedAddress,
} from "@grc/shared/lib/url-safety-server";
import { withCronInstrumentation } from "../lib/cron-instrument";

export const processInterfaceHealthCheck = withCronInstrumentation(
  "interface-health-check",
  async (): Promise<{
    checked: number;
    active: number;
    degraded: number;
    down: number;
  }> => {
    const interfaces = await db
      .select()
      .from(applicationInterface)
      .where(isNotNull(applicationInterface.healthCheckUrl));

    let active = 0;
    let degraded = 0;
    let down = 0;

    // Execute checks in parallel with 5-second timeout
    const results = await Promise.allSettled(
      interfaces.map(async (iface) => {
        const url = iface.healthCheckUrl!;

        // Validate URL (reject private IPs)
        // [OP-112] The result of the check is needed, not just its
        // yes/no: the checked addresses go into the `fetch` as a pin.
        // That is why it stands outside the try block.
        let checked: readonly ResolvedAddress[];
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== "https:") {
            return {
              id: iface.id,
              status: "down" as const,
              previousStatus: iface.healthStatus,
            };
          }
          // #SEC-HIGH-SSRF: previously a hand-rolled regex on the literal
          // hostname. Missed IPv6 entirely, CGNAT (100.64.0.0/10), the
          // link-local space (169.254/16 — incl. AWS/GCP metadata
          // endpoint), and any DNS-name that resolves to a private IP.
          // Now using checkResolvedHostIsPublic from @grc/shared which
          // does an actual DNS lookup + checks every resolved address.
          const hostname = parsed.hostname;
          const safetyCheck = await checkResolvedHostIsPublic(hostname);
          if (!safetyCheck.ok) {
            return {
              id: iface.id,
              status: "down" as const,
              previousStatus: iface.healthStatus,
            };
          }
          checked = safetyCheck.addresses;
        } catch {
          return {
            id: iface.id,
            status: "down" as const,
            previousStatus: iface.healthStatus,
          };
        }

        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);

          // [OP-112] Pinned to the checked addresses. Without the pin
          // `fetch` resolves again; a resolver that switches afterwards
          // would have bypassed the check above completely.
          const response = await fetchResolvedHost(
            url,
            { addresses: checked },
            { method: "HEAD", signal: controller.signal },
          );
          clearTimeout(timeout);

          const status = response.status;
          if (status >= 200 && status < 300) {
            return {
              id: iface.id,
              status: "active" as const,
              previousStatus: iface.healthStatus,
            };
          } else if (status >= 500) {
            return {
              id: iface.id,
              status: "degraded" as const,
              previousStatus: iface.healthStatus,
            };
          }
          return {
            id: iface.id,
            status: "active" as const,
            previousStatus: iface.healthStatus,
          };
        } catch {
          return {
            id: iface.id,
            status: "down" as const,
            previousStatus: iface.healthStatus,
          };
        }
      }),
    );

    // Update statuses
    for (const result of results) {
      if (result.status === "fulfilled") {
        const { id, status } = result.value;
        await db
          .update(applicationInterface)
          .set({ healthStatus: status, lastHealthCheck: new Date() })
          .where(eq(applicationInterface.id, id));

        if (status === "active") active++;
        else if (status === "degraded") degraded++;
        else down++;

        // ── [N-2 · Wave 6a] The sentence that stood here was wrong ──────
        //
        // "real notification dispatch happens in the interface-notification
        // cron downstream". Measured on 2026-09-07:
        //
        //   $ grep -rn "interface-notification" --include=*.ts apps packages
        //   apps/worker/src/crons/interface-health-check.ts:129  (this sentence)
        //   $ ls apps/worker/src/crons/ | grep -i interface
        //   interface-health-check.ts
        //
        // There is no such cron and no entry for it in `JOB_REGISTRY`.
        // `previousStatus` was carried along by the three return paths
        // above, extracted here — and dropped. If an application interface
        // goes down, nobody finds out; the number only appears in the
        // run's aggregate result.
        //
        // The extraction has been removed (it did nothing). The fields on
        // the return value stay — they are exactly what a dispatch would
        // need. The finding is recorded in `docs/UMSETZUNG-WELLE-6A.md` §5:
        // who is to be notified is a business decision.
      }
    }

    return { checked: interfaces.length, active, degraded, down };
  },
);
