import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { ingestRecoveryCase } from "@/lib/normalization/normalize-recovery-case";

const merchantId = `m2-test-${Date.now()}`;

const completeInput = {
  externalEventId: `m2-integration-${Date.now()}`,
  merchantId,
  caseType: "FAILED_PAYMENT" as const,
  amountPaise: 149900,
  currency: "INR" as const,
  paymentStatus: "FAILED" as const,
  paymentMethod: "UPI",
  failureReasonRaw: "Gateway connection timed out at the bank",
  previousAttempts: 1,
  successfulPaymentCount: 4,
  remindersSent: 0,
  disputeActive: false,
  alreadyPaid: false,
  createdAt: "2026-08-23T10:00:00.000Z"
};

describe("M2 persisted lifecycle and audit trail", () => {
  beforeAll(async () => {
    await db.merchant.create({ data: { id: merchantId, name: "M2 Test Merchant" } });
  });

  afterAll(async () => {
    await db.auditEvent.deleteMany({ where: { merchantId } });
    await db.recoveryCase.deleteMany({ where: { merchantId } });
    await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("persists normalized fields, ready state, and lifecycle events transactionally", async () => {
    const recoveryCase = await ingestRecoveryCase(completeInput);
    const events = await db.auditEvent.findMany({ where: { recoveryCaseId: recoveryCase.id }, orderBy: { createdAt: "asc" } });
    const eventTypes = events.map((event) => event.eventType);

    expect(recoveryCase.failureCategory).toBe("TEMPORARY_NETWORK_FAILURE");
    expect(recoveryCase.normalizationSource).toBe("ALIAS_PATTERN");
    expect(recoveryCase.contextState).toBe("READY_FOR_ANALYSIS");
    expect(recoveryCase.lifecycleStatus).toBe("READY_FOR_ANALYSIS");
    expect(eventTypes).toEqual(expect.arrayContaining([
      "CASE_RECEIVED",
      "VALIDATION_PASSED",
      "NORMALIZATION_COMPLETED",
      "CASE_READY_FOR_ANALYSIS",
      "STATE_TRANSITION"
    ]));
  });
});
