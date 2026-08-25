import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApprovalRequestForAction, decideApprovalRequest } from "@/lib/approval/approval";
import { db } from "@/lib/db";
import { executeRecoveryAction } from "@/lib/providers/execute-payment-link";

const merchantId = `m5-approval-${Date.now()}`;
let caseId = "";
let decisionId = "";
let actionId = "";
let approvalId = "";

describe("M5 approval boundary", () => {
  beforeAll(async () => {
    await db.merchant.create({ data: { id: merchantId, name: "M5 Approval Test Merchant" } });
    const recoveryCase = await db.recoveryCase.create({
      data: {
        merchantId,
        externalEventId: "m5-approval-case",
        caseType: "FAILED_PAYMENT",
        amountPaise: 600000,
        currency: "INR",
        paymentStatus: "FAILED",
        failureReasonRaw: "High-value timeout",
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
    const action = await db.recoveryAction.create({
      data: {
        recoveryCaseId: caseId,
        agentDecisionId: decisionId,
        actionType: "CREATE_PAYMENT_LINK",
        actionVersion: "m4-policy-v1",
        idempotencyKey: `${caseId}:CREATE_PAYMENT_LINK:m4-policy-v1`,
        policyOutcome: "REQUIRE_APPROVAL",
        status: "REQUIRES_APPROVAL"
      }
    });
    actionId = action.id;
  });

  afterAll(async () => {
    await db.auditEvent.deleteMany({ where: { merchantId } });
    await db.approvalRequest.deleteMany({ where: { recoveryCaseId: caseId } });
    await db.recoveryAction.deleteMany({ where: { recoveryCaseId: caseId } });
    await db.agentDecision.deleteMany({ where: { id: decisionId } });
    await db.recoveryCase.deleteMany({ where: { id: caseId } });
    await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("creates one approval request and makes repeated approval idempotent", async () => {
    const firstRequest = await createApprovalRequestForAction(actionId);
    approvalId = firstRequest.id;
    const secondRequest = await createApprovalRequestForAction(actionId);
    expect(secondRequest.id).toBe(firstRequest.id);
    expect(firstRequest.status).toBe("PENDING");

    await expect(executeRecoveryAction(actionId)).rejects.toThrow("ACTION_NOT_EXECUTABLE:REQUIRES_APPROVAL");
    await expect(db.recoveryAction.findUnique({ where: { id: actionId } })).resolves.toMatchObject({ status: "REQUIRES_APPROVAL", executionAttemptCount: 0 });

    const approved = await decideApprovalRequest({ approvalRequestId: approvalId, decision: "APPROVE", decidedBy: "test-reviewer" });
    expect(approved.approval.status).toBe("APPROVED");
    expect(approved.action.status).toBe("APPROVED");

    const repeated = await decideApprovalRequest({ approvalRequestId: approvalId, decision: "APPROVE", decidedBy: "test-reviewer" });
    expect(repeated.duplicate).toBe(true);
    expect(repeated.action.id).toBe(approved.action.id);
  });
});
