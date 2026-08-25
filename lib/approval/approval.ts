import { SUPPORTED_ACTIONS, type SupportedAction } from "@/lib/domain/enums";
import { writeAuditEvent } from "@/lib/audit/events";
import { db } from "@/lib/db";
import { evaluatePolicy } from "@/lib/policy/engine";
import { buildPolicyInput } from "@/lib/policy/input";

const supportedActions = new Set<string>(SUPPORTED_ACTIONS);

export async function createApprovalRequestForAction(actionId: string) {
  return db.$transaction(async (tx) => {
    const action = await tx.recoveryAction.findUnique({
      where: { id: actionId },
      include: { recoveryCase: true, agentDecision: true, approvalRequest: true }
    });
    if (!action) throw new Error("RECOVERY_ACTION_NOT_FOUND");
    if (action.approvalRequest) return action.approvalRequest;
    if (action.status !== "REQUIRES_APPROVAL") throw new Error("APPROVAL_NOT_REQUIRED");

    const approval = await tx.approvalRequest.create({
      data: {
        recoveryCaseId: action.recoveryCaseId,
        recoveryActionId: action.id,
        agentDecisionId: action.agentDecisionId,
        requestedActionType: action.actionType,
        actionVersion: action.actionVersion,
        status: "PENDING"
      }
    });
    await writeAuditEvent(tx, {
      merchantId: action.recoveryCase.merchantId,
      recoveryCaseId: action.recoveryCaseId,
      eventType: "APPROVAL_REQUESTED",
      actorType: "OPERATOR",
      message: "Policy requires a human decision before provider execution.",
      metadata: { approvalRequestId: approval.id, actionId: action.id }
    });
    return approval;
  });
}

export async function decideApprovalRequest(input: {
  approvalRequestId: string;
  decision: "APPROVE" | "MODIFY" | "REJECT";
  decidedBy?: string;
  reason?: string;
  modifiedActionType?: string;
}) {
  return db.$transaction(async (tx) => {
    const approval = await tx.approvalRequest.findUnique({
      where: { id: input.approvalRequestId },
      include: { recoveryCase: { include: { merchant: true } }, recoveryAction: true, agentDecision: true }
    });
    if (!approval) throw new Error("APPROVAL_REQUEST_NOT_FOUND");

    if (approval.status !== "PENDING") {
      return { approval, action: approval.recoveryAction, duplicate: true, policy: null };
    }

    if (input.decision === "REJECT") {
      const update = await tx.approvalRequest.updateMany({
        where: { id: approval.id, status: "PENDING" },
        data: { status: "REJECTED", decidedAt: new Date(), decidedBy: input.decidedBy, decisionReason: input.reason }
      });
      if (update.count !== 1) return { approval, action: approval.recoveryAction, duplicate: true, policy: null };
      const action = await tx.recoveryAction.update({ where: { id: approval.recoveryActionId }, data: { status: "REJECTED" } });
      await writeAuditEvent(tx, {
        merchantId: approval.recoveryCase.merchantId,
        recoveryCaseId: approval.recoveryCaseId,
        eventType: "APPROVAL_REJECTED",
        actorType: "OPERATOR",
        message: input.reason ?? "Human rejected the proposed action.",
        metadata: { approvalRequestId: approval.id, actionId: action.id }
      });
      return { approval: await tx.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } }), action, duplicate: false, policy: null };
    }

    const modifiedActionType = input.decision === "MODIFY" ? input.modifiedActionType : approval.recoveryAction.actionType;
    if (!modifiedActionType || !supportedActions.has(modifiedActionType)) throw new Error("UNSUPPORTED_MODIFIED_ACTION");

    const policy = evaluatePolicy(buildPolicyInput(approval.recoveryCase, approval.recoveryAction.source === "OPERATOR"
      ? {
          status: approval.agentDecision.status,
          confidence: approval.agentDecision.confidence,
          recommendedAction: modifiedActionType,
          contactStrategy: modifiedActionType === "CREATE_PAYMENT_LINK" ? "REMIND_ONCE" : "NONE",
          requiresHumanApproval: true
        }
      : {
          status: approval.agentDecision.status,
          confidence: approval.agentDecision.confidence,
          recommendedAction: modifiedActionType,
          contactStrategy: approval.agentDecision.contactStrategy,
          requiresHumanApproval: approval.agentDecision.requiresHumanApproval
        }));
    if (["BLOCK", "SUPPRESS", "EXCEPTION"].includes(policy.outcome)) {
      const update = await tx.approvalRequest.updateMany({
        where: { id: approval.id, status: "PENDING" },
        data: { status: "REJECTED", decidedAt: new Date(), decidedBy: input.decidedBy, decisionReason: `Current policy returned ${policy.outcome}.` }
      });
      if (update.count !== 1) return { approval, action: approval.recoveryAction, duplicate: true, policy };
      const action = await tx.recoveryAction.update({ where: { id: approval.recoveryActionId }, data: { status: policy.outcome === "BLOCK" ? "BLOCKED" : policy.outcome === "SUPPRESS" ? "SUPPRESSED" : "EXCEPTION", policyOutcome: policy.outcome } });
      await writeAuditEvent(tx, {
        merchantId: approval.recoveryCase.merchantId,
        recoveryCaseId: approval.recoveryCaseId,
        eventType: "APPROVAL_REJECTED",
        actorType: "OPERATOR",
        message: `Approval rejected because current policy returned ${policy.outcome}.`,
        metadata: { approvalRequestId: approval.id, actionId: action.id, triggeredRuleIds: policy.triggeredRuleIds }
      });
      return { approval: await tx.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } }), action, duplicate: false, policy };
    }

    const actionVersion = input.decision === "MODIFY" ? "m5-approval-modified-v1" : approval.recoveryAction.actionVersion;
    const idempotencyKey = input.decision === "MODIFY"
      ? `${approval.recoveryCaseId}:${modifiedActionType}:${actionVersion}`
      : approval.recoveryAction.idempotencyKey;
    const update = await tx.approvalRequest.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: {
        status: input.decision === "MODIFY" ? "MODIFIED" : "APPROVED",
        modifiedActionType: input.decision === "MODIFY" ? modifiedActionType : undefined,
        decidedAt: new Date(),
        decidedBy: input.decidedBy,
        decisionReason: input.reason
      }
    });
    if (update.count !== 1) return { approval, action: approval.recoveryAction, duplicate: true, policy };

    const action = await tx.recoveryAction.update({
      where: { id: approval.recoveryActionId },
      data: {
        actionType: modifiedActionType,
        actionVersion,
        idempotencyKey,
        policyOutcome: policy.outcome,
        status: "APPROVED"
      }
    });
    await writeAuditEvent(tx, {
      merchantId: approval.recoveryCase.merchantId,
      recoveryCaseId: approval.recoveryCaseId,
      eventType: input.decision === "MODIFY" ? "APPROVAL_MODIFIED" : "APPROVAL_APPROVED",
      actorType: "OPERATOR",
      message: input.reason ?? `Human ${input.decision.toLowerCase()}d the action after policy recheck.`,
      metadata: { approvalRequestId: approval.id, actionId: action.id, policyOutcome: policy.outcome }
    });
    return { approval: await tx.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } }), action, duplicate: false, policy };
  });
}
