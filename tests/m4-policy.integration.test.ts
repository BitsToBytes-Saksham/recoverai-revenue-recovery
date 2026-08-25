import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { evaluatePolicyForCase } from "@/lib/policy/evaluate-case";

const merchantId = `m4-test-${Date.now()}`;
let caseId = "";
let decisionId = "";

describe("M4 policy persistence and idempotency", () => {
  beforeAll(async () => {
    await db.merchant.create({ data: { id: merchantId, name: "M4 Test Merchant" } });
    const recoveryCase = await db.recoveryCase.create({
      data: {
        merchantId,
        externalEventId: "m4-integration-case",
        caseType: "FAILED_PAYMENT",
        amountPaise: 149900,
        currency: "INR",
        paymentStatus: "FAILED",
        failureReasonRaw: "Temporary timeout",
        rawInputJson: JSON.stringify({ caseType: "FAILED_PAYMENT" }),
        inputState: "VALID",
        lifecycleStatus: "READY_FOR_ANALYSIS",
        contextState: "READY_FOR_ANALYSIS",
        failureCategory: "TEMPORARY_NETWORK_FAILURE",
        normalizationSource: "ALIAS_PATTERN",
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
        model: "test-model",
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
  });

  afterAll(async () => {
    await db.auditEvent.deleteMany({ where: { merchantId } });
    await db.policyEvaluation.deleteMany({ where: { recoveryCaseId: caseId } });
    await db.recoveryAction.deleteMany({ where: { recoveryCaseId: caseId } });
    await db.agentDecision.deleteMany({ where: { id: decisionId } });
    await db.recoveryCase.deleteMany({ where: { id: caseId } });
    await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("persists policy evaluations and prevents duplicate action records", async () => {
    const first = await evaluatePolicyForCase(caseId);
    expect(first.duplicate).toBe(false);
    expect(first.policy?.outcome).toBe("ALLOW_AUTO");
    expect(first.action.status).toBe("ELIGIBLE");
    expect(first.evaluations).toHaveLength(9);

    const second = await evaluatePolicyForCase(caseId);
    expect(second.duplicate).toBe(true);
    expect(second.action.id).toBe(first.action.id);
    expect(second.evaluations).toHaveLength(0);

    await expect(db.recoveryAction.count({ where: { recoveryCaseId: caseId } })).resolves.toBe(1);
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: caseId, eventType: "DUPLICATE_ACTION_IGNORED" } })).resolves.not.toBeNull();
  });
});
