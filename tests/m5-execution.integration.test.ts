import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { executeRecoveryAction } from "@/lib/providers/execute-payment-link";

const merchantId = `m5-provider-failure-${Date.now()}`;
let caseId = "";
let decisionId = "";
let actionId = "";

describe("M5 provider failure containment", () => {
  beforeAll(async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_MODE = "test";
    await db.merchant.create({ data: { id: merchantId, name: "M5 Provider Failure Merchant" } });
    const recoveryCase = await db.recoveryCase.create({
      data: {
        merchantId,
        externalEventId: "m5-provider-failure-case",
        caseType: "FAILED_PAYMENT",
        amountPaise: 149900,
        currency: "INR",
        paymentStatus: "FAILED",
        rawInputJson: "{}",
        lifecycleStatus: "READY_FOR_ANALYSIS",
        contextState: "READY_FOR_ANALYSIS",
        failureCategory: "TEMPORARY_NETWORK_FAILURE",
        normalizationConfidence: 0.95,
        contradictionFlagsJson: "[]",
        safetyFlagsJson: "[]",
        createdAt: new Date("2026-08-24T10:00:00.000Z")
      }
    });
    caseId = recoveryCase.id;
    const decision = await db.agentDecision.create({
      data: {
        recoveryCaseId: caseId,
        provider: "none",
        mode: "DEGRADED",
        status: "VALID",
        schemaVersion: "m3-test",
        recoverabilityScore: 0.8,
        priority: "HIGH",
        recommendedAction: "CREATE_PAYMENT_LINK",
        contactStrategy: "REMIND_ONCE",
        requiresHumanApproval: false,
        confidence: 0.95,
        reasonCodesJson: "[]",
        evidenceFieldsJson: "[]",
        missingInformationJson: "[]",
        explanation: "Test decision",
        alternativesJson: "[]",
        validationIssuesJson: "[]"
      }
    });
    decisionId = decision.id;
    const action = await db.recoveryAction.create({
      data: {
        recoveryCaseId: caseId,
        agentDecisionId: decisionId,
        actionType: "CREATE_PAYMENT_LINK",
        actionVersion: "m4-policy-v1",
        idempotencyKey: `${caseId}:CREATE_PAYMENT_LINK:m4-policy-v1`,
        policyOutcome: "ALLOW_AUTO",
        status: "ELIGIBLE"
      }
    });
    actionId = action.id;
  });

  afterAll(async () => {
    await db.auditEvent.deleteMany({ where: { merchantId } });
    await db.recoveryAction.deleteMany({ where: { id: actionId } });
    await db.agentDecision.deleteMany({ where: { id: decisionId } });
    await db.recoveryCase.deleteMany({ where: { id: caseId } });
    await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("fails safely before provider call when test credentials are missing", async () => {
    const result = await executeRecoveryAction(actionId);
    expect(result.action.status).toBe("FAILED");
    expect(result.action.lastProviderErrorCode).toBe("CONFIGURATION_ERROR");
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: caseId, eventType: "ACTION_EXECUTION_FAILED" } })).resolves.not.toBeNull();

    const blocked = await db.recoveryAction.create({
      data: {
        recoveryCaseId: caseId,
        agentDecisionId: decisionId,
        actionType: "CREATE_PAYMENT_LINK",
        actionVersion: "m5-blocked-v1",
        idempotencyKey: `${caseId}:CREATE_PAYMENT_LINK:m5-blocked-v1`,
        policyOutcome: "BLOCK",
        status: "BLOCKED"
      }
    });
    const suppressed = await db.recoveryAction.create({
      data: {
        recoveryCaseId: caseId,
        agentDecisionId: decisionId,
        actionType: "CREATE_PAYMENT_LINK",
        actionVersion: "m5-suppressed-v1",
        idempotencyKey: `${caseId}:CREATE_PAYMENT_LINK:m5-suppressed-v1`,
        policyOutcome: "SUPPRESS",
        status: "SUPPRESSED"
      }
    });

    await expect(executeRecoveryAction(blocked.id)).rejects.toThrow("ACTION_NOT_EXECUTABLE:BLOCKED");
    await expect(executeRecoveryAction(suppressed.id)).rejects.toThrow("ACTION_NOT_EXECUTABLE:SUPPRESSED");
  });
});
