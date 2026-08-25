import { db } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/events";
import { isUniqueConstraintError } from "@/lib/ingestion/create-recovery-case";
import { evaluatePolicy, type PolicyEvaluationResult } from "@/lib/policy/engine";
import { buildPolicyInput } from "@/lib/policy/input";
import { operatorActionRequestSchema, type OperatorActionRequest } from "@/lib/schemas/operator-action";

export const OPERATOR_ACTION_VERSION = "m8-operator-v1";

function actionStatus(outcome: PolicyEvaluationResult["outcome"]): string {
  switch (outcome) {
    case "ALLOW_AUTO": return "ELIGIBLE";
    case "REQUIRE_APPROVAL": return "REQUIRES_APPROVAL";
    case "BLOCK": return "BLOCKED";
    case "SUPPRESS": return "SUPPRESSED";
    case "EXCEPTION": return "EXCEPTION";
  }
}

function isReviewable(recoveryCase: { lifecycleStatus: string }, decision: { status: string; recommendedAction: string }) {
  return recoveryCase.lifecycleStatus === "HUMAN_REVIEW" ||
    (decision.recommendedAction === "HUMAN_REVIEW" && !["INVALID", "ERROR"].includes(decision.status));
}

function policyDecisionForOperatorAction(decision: {
  status: string;
  confidence: number;
}, requestedAction: string) {
  return {
    status: decision.status,
    confidence: decision.confidence,
    recommendedAction: requestedAction,
    contactStrategy: requestedAction === "CREATE_PAYMENT_LINK" ? "REMIND_ONCE" : "NONE",
    requiresHumanApproval: true
  };
}

export async function requestOperatorRecoveryAction(input: { caseId: string } & OperatorActionRequest) {
  const parsed = operatorActionRequestSchema.safeParse({
    requestedAction: input.requestedAction,
    reason: input.reason
  });
  if (!parsed.success) throw new Error("OPERATOR_ACTION_INPUT_INVALID");

  const reason = parsed.data.reason || null;
  const idempotencyKey = `${input.caseId}:${parsed.data.requestedAction}:${OPERATOR_ACTION_VERSION}`;

  try {
    return await db.$transaction(async (tx) => {
      const recoveryCase = await tx.recoveryCase.findUnique({ where: { id: input.caseId }, include: { merchant: true } });
      if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");

      const decision = await tx.agentDecision.findFirst({
        where: { recoveryCaseId: input.caseId },
        orderBy: { createdAt: "desc" }
      });
      if (!decision) throw new Error("AGENT_DECISION_NOT_FOUND");
      if (!isReviewable(recoveryCase, decision)) throw new Error("OPERATOR_ACTION_NOT_REVIEWABLE");

      const existing = await tx.recoveryAction.findUnique({ where: { idempotencyKey } });
      if (existing) {
        await writeAuditEvent(tx, {
          merchantId: recoveryCase.merchantId,
          recoveryCaseId: recoveryCase.id,
          eventType: "DUPLICATE_OPERATOR_ACTION_IGNORED",
          actorType: "OPERATOR",
          message: "The same operator-selected action was requested previously; no duplicate RecoveryAction was created.",
          metadata: { source: "OPERATOR", requestedAction: parsed.data.requestedAction, actionId: existing.id, idempotencyKey }
        });
        return { duplicate: true, recoveryCase, decision, policy: null, evaluations: [], action: existing };
      }

      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "OPERATOR_ACTION_REQUESTED",
        actorType: "OPERATOR",
        message: "An operator selected a recovery action for deterministic policy evaluation.",
        metadata: { source: "OPERATOR", requestedAction: parsed.data.requestedAction, operatorReason: reason }
      });

      const policyDecision = policyDecisionForOperatorAction(decision, parsed.data.requestedAction);
      const policy = evaluatePolicy(buildPolicyInput(recoveryCase, policyDecision));
      const evaluations = await Promise.all(policy.evaluations.map((evaluation) => tx.policyEvaluation.create({
        data: {
          recoveryCaseId: recoveryCase.id,
          agentDecisionId: decision.id,
          ruleId: evaluation.ruleId,
          result: evaluation.result,
          observedValueJson: JSON.stringify(evaluation.observedValue),
          explanation: evaluation.explanation
        }
      })));

      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "POLICY_EVALUATED",
        message: "Deterministic policy evaluated an operator-selected recovery action.",
        metadata: { source: "OPERATOR", requestedAction: parsed.data.requestedAction, outcome: policy.outcome, triggeredRuleIds: policy.triggeredRuleIds, decisionId: decision.id }
      });

      const action = await tx.recoveryAction.create({
        data: {
          recoveryCaseId: recoveryCase.id,
          agentDecisionId: decision.id,
          actionType: parsed.data.requestedAction,
          actionVersion: OPERATOR_ACTION_VERSION,
          idempotencyKey,
          policyOutcome: policy.outcome,
          status: actionStatus(policy.outcome),
          source: "OPERATOR",
          operatorReason: reason
        }
      });

      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "ACTION_PROPOSED",
        message: "Policy created an operator-selected RecoveryAction proposal.",
        metadata: { source: "OPERATOR", requestedAction: action.actionType, actionId: action.id, status: action.status }
      });

      const eventType = policy.outcome === "BLOCK" ? "POLICY_BLOCKED" : policy.outcome === "REQUIRE_APPROVAL" ? "POLICY_REQUIRES_APPROVAL" : policy.outcome === "SUPPRESS" ? "POLICY_SUPPRESSED" : policy.outcome === "EXCEPTION" ? "POLICY_EXCEPTION" : null;
      if (eventType) {
        await writeAuditEvent(tx, {
          merchantId: recoveryCase.merchantId,
          recoveryCaseId: recoveryCase.id,
          eventType,
          message: policy.explanation,
          metadata: { source: "OPERATOR", actionId: action.id, triggeredRuleIds: policy.triggeredRuleIds }
        });
      }

      return { duplicate: false, recoveryCase, decision, policy, evaluations, action };
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    return db.$transaction(async (tx) => {
      const existing = await tx.recoveryAction.findUnique({ where: { idempotencyKey }, include: { agentDecision: true, recoveryCase: { include: { merchant: true } } } });
      if (!existing) throw error;
      await writeAuditEvent(tx, {
        merchantId: existing.recoveryCase.merchantId,
        recoveryCaseId: existing.recoveryCaseId,
        eventType: "DUPLICATE_OPERATOR_ACTION_IGNORED",
        actorType: "OPERATOR",
        message: "A concurrent operator request resolved to the existing RecoveryAction.",
        metadata: { source: "OPERATOR", requestedAction: existing.actionType, actionId: existing.id, idempotencyKey }
      });
      return { duplicate: true, recoveryCase: existing.recoveryCase, decision: existing.agentDecision, policy: null, evaluations: [], action: existing };
    });
  }
}
