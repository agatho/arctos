// Cron Job: Contract Expiry Monitor (Daily)
// Alerts at notice_period, auto-transitions expired/renewal contracts.

import { db, contract } from "@grc/db";
import { and, sql, eq, isNull } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { insertNotification } from "../lib/notify";

import { log } from "../lib/logger";
interface ContractExpiryResult {
  processed: number;
  notified: number;
  transitioned: number;
}

export const processContractExpiryMonitor = withCronInstrumentation(
  "contract-expiry-monitor",
  async (): Promise<ContractExpiryResult> => {
    const now = new Date();
    let notified = 0;
    let transitioned = 0;

    // 1. Find contracts that are past their expiration date and still active
    const expiredContracts = await db
      .select({
        id: contract.id,
        orgId: contract.orgId,
        title: contract.title,
        status: contract.status,
        expirationDate: contract.expirationDate,
        autoRenewal: contract.autoRenewal,
        renewalPeriodMonths: contract.renewalPeriodMonths,
        ownerId: contract.ownerId,
      })
      .from(contract)
      .where(
        and(
          sql`${contract.status} IN ('active', 'renewal')`,
          sql`${contract.expirationDate}::date < CURRENT_DATE`,
          isNull(contract.deletedAt),
        ),
      );

    for (const c of expiredContracts) {
      try {
        if (c.autoRenewal && c.renewalPeriodMonths) {
          // Auto-renew: extend expiration and set to renewal
          const newExpDate = new Date(c.expirationDate!);
          newExpDate.setMonth(newExpDate.getMonth() + c.renewalPeriodMonths);

          await db
            .update(contract)
            .set({
              expirationDate: newExpDate.toISOString().split("T")[0],
              status: "active",
              updatedAt: now,
            })
            .where(eq(contract.id, c.id));

          if (c.ownerId) {
            await insertNotification(
              {
                userId: c.ownerId,
                orgId: c.orgId,
                type: "status_change" as const,
                entityType: "contract",
                entityId: c.id,
                title: `Contract auto-renewed: ${c.title}`,
                message: `Contract "${c.title}" has been auto-renewed until ${newExpDate.toISOString().split("T")[0]}.`,
                channel: "both" as const,
                templateKey: "contract_auto_renewed",
                templateData: {
                  contractId: c.id,
                  contractTitle: c.title,
                  newExpDate: newExpDate.toISOString(),
                  bodyKey: "contract_expiry_auto_renewed",
                  bodyParams: {
                    contractTitle: c.title,
                    newExpDate: newExpDate.toISOString().slice(0, 10),
                  },
                },
                createdAt: now,
                updatedAt: now,
              },
              { job: "contract-expiry-monitor" },
            );
            notified++;
          }
        } else {
          // Transition to expired
          await db
            .update(contract)
            .set({ status: "expired", updatedAt: now })
            .where(eq(contract.id, c.id));

          if (c.ownerId) {
            await insertNotification(
              {
                userId: c.ownerId,
                orgId: c.orgId,
                type: "deadline_approaching" as const,
                entityType: "contract",
                entityId: c.id,
                title: `Contract expired: ${c.title}`,
                message: `Contract "${c.title}" has expired as of ${c.expirationDate}.`,
                channel: "both" as const,
                templateKey: "contract_expired",
                templateData: {
                  contractId: c.id,
                  contractTitle: c.title,
                  bodyKey: "contract_expiry_expired",
                  bodyParams: {
                    contractTitle: c.title,
                    expirationDate: c.expirationDate ?? "",
                  },
                },
                createdAt: now,
                updatedAt: now,
              },
              { job: "contract-expiry-monitor" },
            );
            notified++;
          }
        }
        transitioned++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.error("[cron:contract-expiry-monitor] Failed for contract", {
          contractId: c.id,
          err: message,
        });
      }
    }

    // 2. Find contracts approaching notice period
    const approachingNotice = await db
      .select({
        id: contract.id,
        orgId: contract.orgId,
        title: contract.title,
        expirationDate: contract.expirationDate,
        noticePeriodDays: contract.noticePeriodDays,
        ownerId: contract.ownerId,
      })
      .from(contract)
      .where(
        and(
          eq(contract.status, "active"),
          isNull(contract.deletedAt),
          sql`${contract.expirationDate}::date - ${contract.noticePeriodDays} = CURRENT_DATE`,
        ),
      );

    for (const c of approachingNotice) {
      try {
        if (!c.ownerId) continue;

        await insertNotification(
          {
            userId: c.ownerId,
            orgId: c.orgId,
            type: "deadline_approaching" as const,
            entityType: "contract",
            entityId: c.id,
            title: `Contract notice period reached: ${c.title}`,
            message: `Contract "${c.title}" reaches its notice period today. Expiration: ${c.expirationDate}. Notice period: ${c.noticePeriodDays} days.`,
            channel: "both" as const,
            templateKey: "contract_notice_period",
            templateData: {
              contractId: c.id,
              contractTitle: c.title,
              expirationDate: c.expirationDate,
              noticePeriodDays: c.noticePeriodDays,
              bodyKey: "contract_expiry_notice_period",
              bodyParams: {
                contractTitle: c.title,
                expirationDate: c.expirationDate ?? "",
                noticeDays: c.noticePeriodDays ?? 0,
              },
            },
            createdAt: now,
            updatedAt: now,
          },
          { job: "contract-expiry-monitor" },
        );
        notified++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.error(
          "[cron:contract-expiry-monitor] Notice alert failed for contract",
          {
            contractId: c.id,
            err: message,
          },
        );
      }
    }

    const totalProcessed = expiredContracts.length + approachingNotice.length;
    return { processed: totalProcessed, notified, transitioned };
  },
);
