import type { Prisma } from "@prisma/client";

import { writeAuditEvent } from "@/lib/audit/events";
import { isUniqueConstraintError } from "@/lib/ingestion/create-recovery-case";
import { db } from "@/lib/db";
import { evaluatePolicy, type PolicyEvaluationResult } from "@/lib/policy/engine";
import { buildPolicyInput } from "@/lib/policy/input";

const ACTION_VERSION = "m4-policy-v1";

function actionStatus(outcome: PolicyEvaluationResult["outcome"]): string {
  switch (outcome) {
    case "ALLOW_AUTO": return "ELIGIBLE";
    case "REQUIRE_APPROVAL": return "REQUIRES_APPROVAL";
    case "BLOCK": return "BLOCKED";
    case "SUPPRESS": return "SUPPRESSED";
    case "EXCEPTION": return "EXCEPTION";
  }
}

async function findLatestDecision(tx: Prisma.TransactionClient, caseId: string) {
  return tx.agentDecision.findFirst({ where: { recoveryCaseId: caseId }, orderBy: { createdAt: "desc" } });
}

export async function evaluatePolicyForCase(caseId: string) {
  try {
    return await db.$transaction(async (tx) => {
      const recoveryCase = await tx.recoveryCase.findUnique({ where: { id: caseId }, include: { merchant: true } });
      if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");

      const decision = await findLatestDecision(tx, caseId);
      if (!decision) throw new Error("AGENT_DECISION_NOT_FOUND");

      const idempotencyKey = `${caseId}:${decision.recommendedAction}:${ACTION_VERSION}`;
      const existingAction = await tx.recoveryAction.findUnique({ where: { idempotencyKey } });
      if (existingAction) {
        await writeAuditEvent(tx, {
          merchantId: recoveryCase.merchantId,
          recoveryCaseId: caseId,
          eventType: "DUPLICATE_ACTION_IGNORED",
          message: "The same policy action was evaluated previously; no duplicate action record was created.",
          metadata: { idempotencyKey, actionId: existingAction.id }
        });
        return { recoveryCase, decision, action: existingAction, evaluations: [], policy: null, duplicate: true };
      }

      const policy = evaluatePolicy(buildPolicyInput(recoveryCase, decision));

      const evaluations = await Promise.all(policy.evaluations.map((evaluation) => tx.policyEvaluation.create({
        data: {
          recoveryCaseId: caseId,
          agentDecisionId: decision.id,
          ruleId: evaluation.ruleId,
          result: evaluation.result,
          observedValueJson: JSON.stringify(evaluation.observedValue),
          explanation: evaluation.explanation
        }
      })));

      const action = await tx.recoveryAction.create({
        data: {
          recoveryCaseId: caseId,
          agentDecisionId: decision.id,
          actionType: decision.recommendedAction,
          actionVersion: ACTION_VERSION,
          idempotencyKey,
          policyOutcome: policy.outcome,
          status: actionStatus(policy.outcome)
        }
      });

      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: caseId,
        eventType: "POLICY_EVALUATED",
        message: policy.explanation,
        metadata: { outcome: policy.outcome, triggeredRuleIds: policy.triggeredRuleIds, decisionId: decision.id }
      });
      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: caseId,
        eventType: "ACTION_PROPOSED",
        message: "Policy created a non-executing RecoveryAction proposal.",
        metadata: { actionId: action.id, actionType: action.actionType, status: action.status }
      });

      const eventType = policy.outcome === "BLOCK" ? "POLICY_BLOCKED" : policy.outcome === "REQUIRE_APPROVAL" ? "POLICY_REQUIRES_APPROVAL" : policy.outcome === "SUPPRESS" ? "POLICY_SUPPRESSED" : policy.outcome === "EXCEPTION" ? "POLICY_EXCEPTION" : null;
      if (eventType) {
        await writeAuditEvent(tx, {
          merchantId: recoveryCase.merchantId,
          recoveryCaseId: caseId,
          eventType,
          message: policy.explanation,
          metadata: { actionId: action.id, triggeredRuleIds: policy.triggeredRuleIds }
        });
      }

      return { recoveryCase, decision, action, evaluations, policy, duplicate: false };
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const action = await db.recoveryAction.findFirst({ where: { recoveryCaseId: caseId, actionVersion: ACTION_VERSION }, orderBy: { createdAt: "desc" } });
      if (action) return { recoveryCase: null, decision: null, action, evaluations: [], policy: null, duplicate: true };
    }
    throw error;
  }
}
