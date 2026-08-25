import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/events";
import type { RecoveryInput } from "@/lib/schemas/recovery-case";

export async function createRecoveryCase(input: RecoveryInput) {
  const merchant = await db.merchant.findUnique({ where: { id: input.merchantId } });

  if (!merchant) {
    throw new Error("MERCHANT_NOT_FOUND");
  }

  return db.$transaction(async (tx) => {
    const recoveryCase = await tx.recoveryCase.create({
      data: {
        merchantId: input.merchantId,
        externalEventId: input.externalEventId,
        caseType: input.caseType,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentStatus: input.paymentStatus,
        paymentMethod: input.paymentMethod,
        failureReasonRaw: input.failureReasonRaw,
        failureCategory: input.failureCategory,
        previousAttempts: input.previousAttempts,
        successfulPaymentCount: input.successfulPaymentCount,
        remindersSent: input.remindersSent,
        disputeActive: input.disputeActive,
        alreadyPaid: input.alreadyPaid,
        checkoutVisits: input.checkoutVisits,
        promiseToPayDate: input.promiseToPayDate ? new Date(input.promiseToPayDate) : undefined,
        riskFlagsJson: input.riskFlags ? JSON.stringify(input.riskFlags) : undefined,
        subscriptionJson: input.subscription ? JSON.stringify(input.subscription) : undefined,
        invoiceJson: input.invoice ? JSON.stringify(input.invoice) : undefined,
        rawInputJson: JSON.stringify(input),
        inputState: "VALID",
        lifecycleStatus: "RECEIVED",
        createdAt: new Date(input.createdAt)
      }
    });

    await writeAuditEvent(tx, {
      merchantId: input.merchantId,
      recoveryCaseId: recoveryCase.id,
      eventType: "CASE_RECEIVED",
      message: "Validated raw input persisted as a RecoveryCase",
      toState: "RECEIVED",
      metadata: { externalEventId: input.externalEventId }
    });

    return recoveryCase;
  });
}

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
