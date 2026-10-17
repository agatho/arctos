import type { EmailProvider } from "@grc/email";
import { enqueueEmail } from "./enqueue";
import type { EnqueueEmailParams, EnqueueResult } from "./enqueue";
import { dispatchOnce } from "./dispatch";

export interface EnqueueAndDispatchParams extends EnqueueEmailParams {
  provider?: EmailProvider;
}

/**
 * For priority-20 mail, where somebody is watching a spinner.
 *
 * The ledger row is written FIRST and only then is a send attempted. If the
 * attempt fails for any reason the row is already `queued` and the worker
 * collects it on the next tick, so nothing can be lost. The idempotency key and
 * the `sending` status guard stop the worker from sending it twice.
 *
 * `dispatchOnce` is called with `onlyId` set to the row this call just
 * inserted. Without it, `claimBatch` claims whatever is at the head of the
 * queue ordered by priority — under concurrent enqueues that is not
 * necessarily this row, which would make the "sent inline" guarantee
 * probabilistic instead of guaranteed for the row the caller is waiting on.
 *
 * Note on `params.tx`: if the caller passes an uncommitted transaction as
 * `enqueueParams.tx`, the row is written on that connection but is not yet
 * visible outside it. The `dispatchOnce` call above runs on a separate
 * connection (it does not know about the caller's `tx`), so `claimBatch`
 * cannot see the row and the inline send is a no-op; the worker picks the
 * row up on its next tick once the caller's transaction commits. This is
 * graceful degradation, not a defect — the row is still durable — but it is
 * a silent one, and the caller most likely to hit it is a future
 * registration flow that enqueues inside its own signup transaction.
 */
export async function enqueueAndDispatch(
  params: EnqueueAndDispatchParams,
): Promise<EnqueueResult> {
  const { provider, ...enqueueParams } = params;
  const result = await enqueueEmail(enqueueParams);
  if (!result.enqueued) return result;

  try {
    await dispatchOnce({
      provider,
      batchSize: 1,
      concurrency: 1,
      budgetMs: 15_000,
      workerId: "inline",
      onlyId: result.id,
    });
  } catch {
    // Deliberately swallowed: the row is durable and queued. An inline send is
    // an optimisation, never the guarantee.
  }
  return result;
}
