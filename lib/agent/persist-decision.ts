import type { RecoveryCase } from "@prisma/client";

import { db } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/events";
import { decideRecoveryCase, type DecisionContext, type DecisionProvider } from "@/lib/agent/decision-engine";

function parseStringArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function toDecisionContext(recoveryCase: RecoveryCase): DecisionContext {
  return {
    caseType: recoveryCase.caseType,
    amountPaise: recoveryCase.amountPaise,
    paymentStatus: recoveryCase.paymentStatus,
    failureCategory: recoveryCase.failureCategory,
    normalizationConfidence: recoveryCase.normalizationConfidence,
    contextState: recoveryCase.contextState,
    contextIssues: parseStringArray(recoveryCase.contextIssuesJson),
    contradictionFlags: parseStringArray(recoveryCase.contradictionFlagsJson),
    safetyFlags: parseStringArray(recoveryCase.safetyFlagsJson),
    previousAttempts: recoveryCase.previousAttempts,
    successfulPaymentCount: recoveryCase.successfulPaymentCount,
    remindersSent: recoveryCase.remindersSent,
    checkoutVisits: recoveryCase.checkoutVisits
  };
}

export async function decideAndPersistRecoveryCase(caseId: string, provider?: DecisionProvider) {
  const recoveryCase = await db.recoveryCase.findUnique({ where: { id: caseId } });
  if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");

  const result = await decideRecoveryCase(toDecisionContext(recoveryCase), provider);
  const { decision } = await db.$transaction(async (tx) => {
    const created = await tx.agentDecision.create({
      data: {
      recoveryCaseId: recoveryCase.id,
      provider: result.provider,
      mode: result.mode,
        status: result.status,
        model: result.model,
        schemaVersion: "m3-agent-decision-v1",
        recoverabilityScore: result.decision.recoverabilityScore,
        priority: result.decision.priority,
        recommendedAction: result.decision.recommendedAction,
        contactStrategy: result.decision.contactStrategy,
        requiresHumanApproval: result.decision.requiresHumanApproval,
        confidence: result.decision.confidence,
        reasonCodesJson: JSON.stringify(result.decision.reasonCodes),
        evidenceFieldsJson: JSON.stringify(result.decision.evidenceFields),
        missingInformationJson: JSON.stringify(result.decision.missingInformation),
        explanation: result.decision.explanation,
        alternativesJson: JSON.stringify(result.decision.alternatives),
        validationIssuesJson: JSON.stringify(result.validationIssues)
      }
    });

    await writeAuditEvent(tx, {
      merchantId: recoveryCase.merchantId,
      recoveryCaseId: recoveryCase.id,
      eventType: "AGENT_DECISION_CREATED",
      message: "Validated M3 recommendation persisted; no financial action executed",
      metadata: {
        decisionId: created.id,
        provider: result.provider,
        mode: result.mode,
        status: result.status,
        recommendedAction: result.decision.recommendedAction
      }
    });

    return { decision: created };
  });

  return { recoveryCase, result, decision };
}
