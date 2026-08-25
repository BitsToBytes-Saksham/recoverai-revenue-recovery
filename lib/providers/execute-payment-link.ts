import { writeAuditEvent } from "@/lib/audit/events";
import { db } from "@/lib/db";
import { evaluatePolicy } from "@/lib/policy/engine";
import { buildPolicyInput } from "@/lib/policy/input";
import { createRazorpayClient, RazorpayProviderError, type RazorpayPaymentLink } from "@/lib/providers/razorpay";

export type RazorpayClient = ReturnType<typeof createRazorpayClient>;
export type RazorpayClientFactory = () => RazorpayClient;

function providerReference(actionId: string): string {
  return `RR-${actionId}`;
}

function policyDecisionForAction(action: {
  source: string;
  actionType: string;
  agentDecision: {
    status: string;
    confidence: number;
    recommendedAction: string;
    contactStrategy: string;
    requiresHumanApproval: boolean;
  };
}) {
  if (action.source !== "OPERATOR") return action.agentDecision;
  return {
    status: action.agentDecision.status,
    confidence: action.agentDecision.confidence,
    recommendedAction: action.actionType,
    contactStrategy: action.actionType === "CREATE_PAYMENT_LINK" ? "REMIND_ONCE" : "NONE",
    requiresHumanApproval: true
  };
}

async function finalizeSuccess(actionId: string, link: RazorpayPaymentLink, eventType: "PAYMENT_LINK_CREATED" | "PROVIDER_RECONCILED") {
  return db.$transaction(async (tx) => {
    const current = await tx.recoveryAction.findUnique({ where: { id: actionId } });
    if (!current) throw new Error("RECOVERY_ACTION_NOT_FOUND");
    const recoveryCase = await tx.recoveryCase.findUnique({ where: { id: current.recoveryCaseId } });
    if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");
    const action = await tx.recoveryAction.update({
      where: { id: actionId },
      data: {
        status: "EXECUTED",
        provider: "RAZORPAY",
        providerPaymentLinkId: link.id,
        providerShortUrl: link.short_url,
        providerReference: link.reference_id,
        providerStatus: link.status,
        executedAt: new Date()
      }
    });
    await writeAuditEvent(tx, {
      merchantId: recoveryCase.merchantId,
      recoveryCaseId: action.recoveryCaseId,
      eventType,
      message: eventType === "PAYMENT_LINK_CREATED" ? "Razorpay Standard Payment Link created in test mode." : "Existing Razorpay Payment Link found during reconciliation.",
      metadata: { actionId: action.id, providerPaymentLinkId: link.id, providerReference: link.reference_id }
    });
    return action;
  });
}

async function markProviderFailure(actionId: string, error: RazorpayProviderError) {
  const status = error.ambiguous ? "RECONCILIATION_REQUIRED" : "FAILED";
  return db.$transaction(async (tx) => {
    const current = await tx.recoveryAction.findUnique({ where: { id: actionId } });
    if (!current) throw new Error("RECOVERY_ACTION_NOT_FOUND");
    const recoveryCase = await tx.recoveryCase.findUnique({ where: { id: current.recoveryCaseId } });
    if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");
    const action = await tx.recoveryAction.update({
      where: { id: actionId },
      data: {
        status,
        lastProviderErrorCode: error.code,
        lastProviderErrorMessage: error.message,
        failedAt: status === "FAILED" ? new Date() : undefined,
        reconciliationRequiredAt: status === "RECONCILIATION_REQUIRED" ? new Date() : undefined
      }
    });
    await writeAuditEvent(tx, {
      merchantId: recoveryCase.merchantId,
      recoveryCaseId: action.recoveryCaseId,
      eventType: status === "RECONCILIATION_REQUIRED" ? "PROVIDER_RECONCILIATION_REQUIRED" : "ACTION_EXECUTION_FAILED",
      message: error.message,
      metadata: { actionId: action.id, providerErrorCode: error.code, status }
    });
    return action;
  });
}

async function claimAction(actionId: string) {
  return db.$transaction(async (tx) => {
    const action = await tx.recoveryAction.findUnique({
      where: { id: actionId },
      include: { recoveryCase: { include: { merchant: true } }, agentDecision: true, approvalRequest: true }
    });
    if (!action) throw new Error("RECOVERY_ACTION_NOT_FOUND");
    if (action.status === "EXECUTED" && action.providerPaymentLinkId) return { kind: "DUPLICATE" as const, action };
    if (action.status === "RECONCILIATION_REQUIRED") return { kind: "RECONCILE" as const, action };
    if (action.status === "EXECUTING") throw new Error("ACTION_ALREADY_EXECUTING");
    if (!["ELIGIBLE", "APPROVED"].includes(action.status)) throw new Error(`ACTION_NOT_EXECUTABLE:${action.status}`);
    if (action.actionType !== "CREATE_PAYMENT_LINK") throw new Error("UNSUPPORTED_PROVIDER_ACTION");
    if (action.status === "APPROVED" && !action.approvalRequest) throw new Error("APPROVAL_RECORD_MISSING");
    if (action.status === "APPROVED" && !["APPROVED", "MODIFIED"].includes(action.approvalRequest?.status ?? "")) throw new Error("APPROVAL_NOT_CONSUMABLE");

    const policy = evaluatePolicy(buildPolicyInput(action.recoveryCase, policyDecisionForAction(action)));
    if (["BLOCK", "SUPPRESS", "EXCEPTION"].includes(policy.outcome)) throw new Error(`POLICY_NOT_EXECUTABLE:${policy.outcome}`);
    if (action.status === "ELIGIBLE" && policy.outcome !== "ALLOW_AUTO") throw new Error(`STALE_POLICY:${policy.outcome}`);
    if (action.status === "APPROVED" && !["ALLOW_AUTO", "REQUIRE_APPROVAL"].includes(policy.outcome)) throw new Error(`STALE_POLICY:${policy.outcome}`);

    const reference = action.providerReference ?? providerReference(action.id);
    const claimed = await tx.recoveryAction.updateMany({
      where: { id: action.id, status: { in: ["ELIGIBLE", "APPROVED"] } },
      data: {
        status: "EXECUTING",
        provider: "RAZORPAY",
        providerReference: reference,
        executionAttemptCount: { increment: 1 },
        executionStartedAt: new Date()
      }
    });
    if (claimed.count !== 1) throw new Error("ACTION_ALREADY_CLAIMED");
    await writeAuditEvent(tx, {
      merchantId: action.recoveryCase.merchantId,
      recoveryCaseId: action.recoveryCaseId,
      eventType: "ACTION_EXECUTION_STARTED",
      message: "Eligible RecoveryAction claimed for Razorpay test-mode execution.",
      metadata: { actionId: action.id, providerReference: reference, approvalRequired: action.status === "APPROVED" }
    });
    return { kind: "CLAIMED" as const, action: { ...action, providerReference: reference } };
  });
}

export async function reconcileRecoveryAction(actionId: string, clientFactory: RazorpayClientFactory = createRazorpayClient) {
  const action = await db.recoveryAction.findUnique({ where: { id: actionId } });
  if (!action) throw new Error("RECOVERY_ACTION_NOT_FOUND");
  if (!action.providerReference) throw new Error("PROVIDER_REFERENCE_MISSING");
  const client = clientFactory();
  const result = await client.fetchStandardPaymentLinksByReference(action.providerReference);
  const link = result.links.find((item) => item.reference_id === action.providerReference);
  if (!link) {
    await db.recoveryAction.update({ where: { id: actionId }, data: { status: "RECONCILIATION_REQUIRED" } });
    return { action: await db.recoveryAction.findUniqueOrThrow({ where: { id: actionId } }), found: false, collectionField: result.collectionField };
  }
  return { action: await finalizeSuccess(actionId, link, "PROVIDER_RECONCILED"), found: true, collectionField: result.collectionField };
}

export async function executeRecoveryAction(actionId: string, clientFactory: RazorpayClientFactory = createRazorpayClient) {
  const claim = await claimAction(actionId);
  if (claim.kind === "DUPLICATE") return { action: claim.action, duplicate: true, reconciled: false };
  if (claim.kind === "RECONCILE") return { ...(await reconcileRecoveryAction(actionId, clientFactory)), duplicate: false, reconciled: true };

  try {
    const client = clientFactory();
    const link = await client.createStandardPaymentLink({
      amountPaise: claim.action.recoveryCase.amountPaise,
      referenceId: claim.action.providerReference!,
      caseId: claim.action.recoveryCaseId,
      actionId: claim.action.id
    });
    return { action: await finalizeSuccess(actionId, link, "PAYMENT_LINK_CREATED"), duplicate: false, reconciled: false };
  } catch (error) {
    const providerError = error instanceof RazorpayProviderError ? error : new RazorpayProviderError("Unexpected Razorpay execution failure", "NETWORK_ERROR", undefined, true);
    if (providerError.ambiguous) {
      try {
        const reconciled = await reconcileRecoveryAction(actionId, clientFactory);
        if (reconciled.found) return { action: reconciled.action, duplicate: false, reconciled: true };
      } catch {
        // Keep the action in reconciliation-required state below.
      }
    }
    return { action: await markProviderFailure(actionId, providerError), duplicate: false, reconciled: false };
  }
}
