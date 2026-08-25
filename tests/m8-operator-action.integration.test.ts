import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";

import { createApprovalRequestForAction, decideApprovalRequest } from "@/lib/approval/approval";
import { db } from "@/lib/db";
import { requestOperatorRecoveryAction } from "@/lib/operator/request-action";
import { executeRecoveryAction } from "@/lib/providers/execute-payment-link";
import type { RazorpayClient } from "@/lib/providers/execute-payment-link";

const merchantId = `m8-operator-${Date.now()}`;
const caseIds: string[] = [];

async function createReviewCase(externalEventId: string, overrides: Partial<Prisma.RecoveryCaseUncheckedCreateInput> = {}) {
  const recoveryCase = await db.recoveryCase.create({
    data: {
      merchantId,
      externalEventId,
      caseType: "FAILED_PAYMENT",
      amountPaise: 149900,
      currency: "INR",
      paymentStatus: "FAILED",
      rawInputJson: "{}",
      inputState: "VALID",
      lifecycleStatus: "HUMAN_REVIEW",
      contextState: "READY_FOR_ANALYSIS",
      failureCategory: "TEMPORARY_NETWORK_FAILURE",
      normalizationSource: "ALIAS_PATTERN",
      normalizationConfidence: 0.92,
      contradictionFlagsJson: "[]",
      safetyFlagsJson: "[]",
      createdAt: new Date("2026-08-24T10:00:00.000Z"),
      ...overrides
    }
  });
  caseIds.push(recoveryCase.id);
  const decision = await db.agentDecision.create({
    data: {
      recoveryCaseId: recoveryCase.id,
      provider: "gemini",
      mode: "DEGRADED",
      status: "FALLBACK",
      model: "gemini-3.7-flash",
      schemaVersion: "m3-test",
      recoverabilityScore: 0,
      priority: "HIGH",
      recommendedAction: "HUMAN_REVIEW",
      contactStrategy: "NONE",
      requiresHumanApproval: true,
      confidence: 0.2,
      reasonCodesJson: JSON.stringify(["SAFE_FALLBACK"]),
      evidenceFieldsJson: JSON.stringify(["failureCategory", "contextState"]),
      missingInformationJson: "[]",
      explanation: "Safe test fallback",
      alternativesJson: JSON.stringify([{ action: "NO_ACTION", rejectedBecause: ["No autonomous action"] }]),
      validationIssuesJson: JSON.stringify(["Provider unavailable"])
    }
  });
  return { recoveryCase, decision };
}

function fakeRazorpayClient(calls: { count: number }): RazorpayClient {
  return {
    createStandardPaymentLink: async (input) => {
      calls.count += 1;
      return {
        id: "plink_operator_test_001",
        short_url: "https://rzp.io/test-operator-001",
        status: "created",
        reference_id: input.referenceId,
        amount: input.amountPaise,
        currency: "INR"
      };
    },
    fetchStandardPaymentLinkById: async () => ({
      id: "plink_operator_test_001",
      short_url: "https://rzp.io/test-operator-001",
      status: "created",
      reference_id: "unused",
      amount: 149900,
      currency: "INR"
    }),
    fetchStandardPaymentLinksByReference: async () => ({ links: [], collectionField: "items" })
  };
}

describe("M8 operator-selected recovery action", () => {
  beforeAll(async () => {
    await db.merchant.create({ data: { id: merchantId, name: "M8 Operator Test Merchant" } });
  });

  afterAll(async () => {
    await db.merchant.delete({ where: { id: merchantId } });
    await db.$disconnect();
  });

  it("persists an operator CREATE_PAYMENT_LINK request through policy without mutating AI provenance", async () => {
    const { recoveryCase, decision } = await createReviewCase("m8-operator-happy");

    const first = await requestOperatorRecoveryAction({
      caseId: recoveryCase.id,
      requestedAction: "CREATE_PAYMENT_LINK",
      reason: "Customer has a recent successful payment history and requested a retry."
    });
    const duplicate = await requestOperatorRecoveryAction({ caseId: recoveryCase.id, requestedAction: "CREATE_PAYMENT_LINK" });

    expect(first.duplicate).toBe(false);
    expect(first.policy?.outcome).toBe("REQUIRE_APPROVAL");
    expect(first.action).toMatchObject({ actionType: "CREATE_PAYMENT_LINK", status: "REQUIRES_APPROVAL", source: "OPERATOR", operatorReason: "Customer has a recent successful payment history and requested a retry." });
    expect(first.evaluations).toHaveLength(9);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.action.id).toBe(first.action.id);
    await expect(db.recoveryAction.count({ where: { recoveryCaseId: recoveryCase.id, actionVersion: "m8-operator-v1" } })).resolves.toBe(1);
    await expect(db.agentDecision.findUnique({ where: { id: decision.id } })).resolves.toMatchObject({ recommendedAction: "HUMAN_REVIEW" });
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "OPERATOR_ACTION_REQUESTED", actorType: "OPERATOR" } })).resolves.not.toBeNull();
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "DUPLICATE_OPERATOR_ACTION_IGNORED" } })).resolves.not.toBeNull();
  });

  it("uses approval CAS and executes an approved operator link exactly once", async () => {
    const { recoveryCase } = await createReviewCase("m8-operator-execution");
    const requested = await requestOperatorRecoveryAction({ caseId: recoveryCase.id, requestedAction: "CREATE_PAYMENT_LINK" });
    const actionId = requested.action.id;

    const firstApproval = await createApprovalRequestForAction(actionId);
    const secondApproval = await createApprovalRequestForAction(actionId);
    expect(secondApproval.id).toBe(firstApproval.id);
    await expect(executeRecoveryAction(actionId)).rejects.toThrow("ACTION_NOT_EXECUTABLE:REQUIRES_APPROVAL");

    const approved = await decideApprovalRequest({ approvalRequestId: firstApproval.id, decision: "APPROVE", decidedBy: "m8-operator-test" });
    const repeatedApproval = await decideApprovalRequest({ approvalRequestId: firstApproval.id, decision: "APPROVE", decidedBy: "m8-operator-test" });
    expect(approved.approval.status).toBe("APPROVED");
    expect(approved.action).toMatchObject({ status: "APPROVED", actionType: "CREATE_PAYMENT_LINK", source: "OPERATOR" });
    expect(repeatedApproval.duplicate).toBe(true);

    const calls = { count: 0 };
    const firstExecution = await executeRecoveryAction(actionId, () => fakeRazorpayClient(calls));
    const secondExecution = await executeRecoveryAction(actionId, () => fakeRazorpayClient(calls));
    expect(firstExecution).toMatchObject({ duplicate: false, reconciled: false, action: { status: "EXECUTED", source: "OPERATOR", providerPaymentLinkId: "plink_operator_test_001" } });
    expect(secondExecution).toMatchObject({ duplicate: true, action: { id: actionId, status: "EXECUTED", providerPaymentLinkId: "plink_operator_test_001", providerReference: `RR-${actionId}` } });
    expect(calls.count).toBe(1);
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "APPROVAL_REQUESTED" } })).resolves.not.toBeNull();
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "APPROVAL_APPROVED" } })).resolves.not.toBeNull();
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "ACTION_EXECUTION_STARTED" } })).resolves.not.toBeNull();
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "PAYMENT_LINK_CREATED" } })).resolves.not.toBeNull();
  }, 30000);

  it.each([
    ["already-paid", { alreadyPaid: true, paymentStatus: "PAID" }, "BLOCKED", "BLOCK"],
    ["dispute", { disputeActive: true }, "BLOCKED", "BLOCK"],
    ["incomplete", { contextState: "INSUFFICIENT_INFORMATION" }, "EXCEPTION", "EXCEPTION"],
    ["contradictory", { contextState: "CONTRADICTORY", contradictionFlagsJson: JSON.stringify(["conflicting payment state"]) }, "EXCEPTION", "EXCEPTION"]
  ])("keeps %s cases behind deterministic policy", async (label, overrides, actionStatus, policyOutcome) => {
    const { recoveryCase } = await createReviewCase(`m8-operator-${label}`, overrides);
    const result = await requestOperatorRecoveryAction({ caseId: recoveryCase.id, requestedAction: "CREATE_PAYMENT_LINK" });
    expect(result.policy?.outcome).toBe(policyOutcome);
    expect(result.action.status).toBe(actionStatus);
    await expect(executeRecoveryAction(result.action.id)).rejects.toThrow(`ACTION_NOT_EXECUTABLE:${actionStatus}`);
  });

  it("does not allow a HUMAN_REVIEW action to execute at the provider boundary", async () => {
    const { recoveryCase, decision } = await createReviewCase("m8-operator-human-review-boundary");
    const action = await db.recoveryAction.create({
      data: {
        recoveryCaseId: recoveryCase.id,
        agentDecisionId: decision.id,
        actionType: "HUMAN_REVIEW",
        actionVersion: "m8-human-review-boundary-v1",
        idempotencyKey: `${recoveryCase.id}:HUMAN_REVIEW:m8-human-review-boundary-v1`,
        policyOutcome: "REQUIRE_APPROVAL",
        status: "APPROVED"
      }
    });
    await expect(executeRecoveryAction(action.id)).rejects.toThrow("UNSUPPORTED_PROVIDER_ACTION");
  });
});
