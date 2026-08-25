import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/events";
import { assessContext, lifecycleOutcome, type ContextAssessment, type ContextCandidate } from "@/lib/normalization/context";
import type { FailureNormalization } from "@/lib/normalization/normalize-failure";
import { classifyFailureSemantically } from "@/lib/normalization/semantic-classifier";
import { resolveFailureCategory, type SemanticClassifier } from "@/lib/normalization/resolve-failure-category";
import { transitionCaseInTransaction } from "@/lib/lifecycle/transition";

function parseJsonRecord(value: string | null): Record<string, unknown> {
  if (!value) return {};
  const parsed: unknown = JSON.parse(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}

function parseOptionalJson(value: string | null): unknown {
  if (!value) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function buildCandidate(recoveryCase: {
  rawInputJson: string;
  merchantId: string;
  externalEventId: string;
  caseType: string;
  amountPaise: number;
  paymentStatus: string;
  paymentMethod: string | null;
  failureReasonRaw: string | null;
  failureCategory: string | null;
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  disputeActive: boolean;
  alreadyPaid: boolean;
  checkoutVisits: number | null;
  subscriptionJson: string | null;
  invoiceJson: string | null;
  createdAt: Date;
}): ContextCandidate {
  const raw = parseJsonRecord(recoveryCase.rawInputJson);
  return {
    ...raw,
    merchantId: recoveryCase.merchantId,
    externalEventId: recoveryCase.externalEventId,
    caseType: recoveryCase.caseType,
    amountPaise: recoveryCase.amountPaise,
    paymentStatus: recoveryCase.paymentStatus,
    paymentMethod: recoveryCase.paymentMethod ?? raw.paymentMethod,
    failureReasonRaw: recoveryCase.failureReasonRaw ?? raw.failureReasonRaw,
    failureCategory: recoveryCase.failureCategory ?? raw.failureCategory,
    previousAttempts: recoveryCase.previousAttempts ?? raw.previousAttempts,
    successfulPaymentCount: recoveryCase.successfulPaymentCount ?? raw.successfulPaymentCount,
    remindersSent: recoveryCase.remindersSent ?? raw.remindersSent,
    disputeActive: recoveryCase.disputeActive,
    alreadyPaid: recoveryCase.alreadyPaid,
    checkoutVisits: recoveryCase.checkoutVisits ?? raw.checkoutVisits,
    subscription: raw.subscription ?? parseOptionalJson(recoveryCase.subscriptionJson),
    invoice: raw.invoice ?? parseOptionalJson(recoveryCase.invoiceJson),
    createdAt: raw.createdAt ?? recoveryCase.createdAt.toISOString()
  };
}

async function loadCaseForNormalization(tx: Prisma.TransactionClient, caseId: string) {
  return tx.recoveryCase.findUnique({ where: { id: caseId } });
}

export async function normalizeRecoveryCase(caseId: string, classifier: SemanticClassifier = classifyFailureSemantically) {
  const existingCase = await db.recoveryCase.findUnique({ where: { id: caseId } });
  if (!existingCase) throw new Error("RECOVERY_CASE_NOT_FOUND");

  if (["READY_FOR_ANALYSIS", "HUMAN_REVIEW", "EXCEPTION", "DUPLICATE_IGNORED"].includes(existingCase.lifecycleStatus)) {
    return existingCase;
  }

  let candidate: ContextCandidate;
  let normalization: FailureNormalization;
  let assessment: ContextAssessment;
  let outcome: "READY_FOR_ANALYSIS" | "HUMAN_REVIEW" | "EXCEPTION";

  try {
    candidate = buildCandidate(existingCase);
    normalization = await resolveFailureCategory(candidate, classifier);
    assessment = assessContext(candidate, normalization.category);
    outcome = lifecycleOutcome(assessment, normalization.category) as "READY_FOR_ANALYSIS" | "HUMAN_REVIEW" | "EXCEPTION";
  } catch {
    candidate = {
      merchantId: existingCase.merchantId,
      externalEventId: existingCase.externalEventId,
      caseType: existingCase.caseType,
      amountPaise: existingCase.amountPaise,
      paymentStatus: existingCase.paymentStatus,
      failureReasonRaw: existingCase.failureReasonRaw,
      failureCategory: existingCase.failureCategory,
      createdAt: existingCase.createdAt.toISOString()
    };
    normalization = {
      category: "UNKNOWN_FAILURE" as const,
      source: "UNKNOWN" as const,
      confidence: 0,
      evidence: ["Raw input could not be reconstructed for normalization"]
    };
    assessment = {
      state: "MALFORMED",
      missingFields: [],
      issues: ["rawInputJson could not be parsed"],
      contradictionFlags: [],
      safetyFlags: []
    };
    outcome = "EXCEPTION";
  }

  return db.$transaction(async (tx) => {
    let recoveryCase = await loadCaseForNormalization(tx, caseId);
    if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND");

    if (["READY_FOR_ANALYSIS", "HUMAN_REVIEW", "EXCEPTION", "DUPLICATE_IGNORED"].includes(recoveryCase.lifecycleStatus)) {
      return recoveryCase;
    }

    if (recoveryCase.lifecycleStatus !== "RECEIVED") {
      throw new Error(`INVALID_NORMALIZATION_START_STATE:${recoveryCase.lifecycleStatus}`);
    }

    recoveryCase = await transitionCaseInTransaction(tx, recoveryCase, "VALIDATING", "M1 structural validation already passed");
    await writeAuditEvent(tx, {
      merchantId: recoveryCase.merchantId,
      recoveryCaseId: recoveryCase.id,
      eventType: "VALIDATION_PASSED",
      message: "Validated input entered the M2 lifecycle"
    });

    recoveryCase = await transitionCaseInTransaction(tx, recoveryCase, "NORMALIZING", "Begin deterministic normalization");

    recoveryCase = await tx.recoveryCase.update({
      where: { id: recoveryCase.id },
      data: {
        failureCategory: normalization.category,
        normalizationSource: normalization.source,
        normalizationConfidence: normalization.confidence,
        normalizationEvidenceJson: JSON.stringify(normalization.evidence),
        normalizedAt: new Date(),
        contextState: assessment.state,
        contextIssuesJson: JSON.stringify(assessment.issues),
        contradictionFlagsJson: JSON.stringify(assessment.contradictionFlags),
        safetyFlagsJson: JSON.stringify(assessment.safetyFlags)
      }
    });

    await writeAuditEvent(tx, {
      merchantId: recoveryCase.merchantId,
      recoveryCaseId: recoveryCase.id,
      eventType: normalization.category === "UNKNOWN_FAILURE" || normalization.category === "UNSUPPORTED_CASE" ? "NORMALIZATION_UNKNOWN" : "NORMALIZATION_COMPLETED",
      message: "Deterministic normalization completed",
      metadata: {
        category: normalization.category,
        source: normalization.source,
        confidence: normalization.confidence,
        evidence: normalization.evidence
      }
    });

    if (assessment.contradictionFlags.length > 0) {
      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "CONTRADICTION_DETECTED",
        message: "Deterministic semantic invariant failed",
        metadata: { flags: assessment.contradictionFlags, issues: assessment.issues }
      });
    }

    if (assessment.state === "PARTIALLY_COMPLETE" || assessment.state === "INSUFFICIENT_INFORMATION") {
      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "CONTEXT_INSUFFICIENT",
        message: "Case needs more context before later analysis",
        metadata: { state: assessment.state, missingFields: assessment.missingFields }
      });
    }

    recoveryCase = await loadCaseForNormalization(tx, recoveryCase.id);
    if (!recoveryCase) throw new Error("RECOVERY_CASE_NOT_FOUND_AFTER_NORMALIZATION");

    recoveryCase = await transitionCaseInTransaction(tx, recoveryCase, outcome, `M3 routed case to ${outcome}`);

    if (outcome === "READY_FOR_ANALYSIS") {
      await writeAuditEvent(tx, {
        merchantId: recoveryCase.merchantId,
        recoveryCaseId: recoveryCase.id,
        eventType: "CASE_READY_FOR_ANALYSIS",
        message: "Case has complete trusted context for a later decision engine"
      });
    }

    return recoveryCase;
  });
}

export async function ingestRecoveryCase(
  input: Parameters<typeof import("@/lib/ingestion/create-recovery-case").createRecoveryCase>[0],
  classifier: SemanticClassifier = classifyFailureSemantically
) {
  const { createRecoveryCase } = await import("@/lib/ingestion/create-recovery-case");
  const created = await createRecoveryCase(input);
  return normalizeRecoveryCase(created.id, classifier);
}
