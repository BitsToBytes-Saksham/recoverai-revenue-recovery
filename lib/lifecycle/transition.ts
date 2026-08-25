import type { Prisma } from "@prisma/client";

import { writeAuditEvent } from "@/lib/audit/events";
import { assertAllowedTransition } from "@/lib/lifecycle/state-machine";
import type { LifecycleState } from "@/lib/domain/enums";

export async function transitionCaseInTransaction(
  tx: Prisma.TransactionClient,
  current: { id: string; merchantId: string; lifecycleStatus: string },
  toState: LifecycleState,
  message: string
) {
  assertAllowedTransition(current.lifecycleStatus, toState);

  const updated = await tx.recoveryCase.update({
    where: { id: current.id },
    data: { lifecycleStatus: toState }
  });

  await writeAuditEvent(tx, {
    merchantId: current.merchantId,
    recoveryCaseId: current.id,
    eventType: "STATE_TRANSITION",
    message,
    fromState: current.lifecycleStatus,
    toState,
    metadata: { transition: `${current.lifecycleStatus}->${toState}` }
  });

  return updated;
}
