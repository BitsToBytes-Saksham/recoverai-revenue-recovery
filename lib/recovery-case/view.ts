import type { RecoveryCase } from "@prisma/client";

function parseStringArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function parseEvidence(value: string | null): string[] {
  return parseStringArray(value);
}

export function toRecoveryCaseView(recoveryCase: RecoveryCase) {
  return {
    id: recoveryCase.id,
    merchantId: recoveryCase.merchantId,
    externalEventId: recoveryCase.externalEventId,
    caseType: recoveryCase.caseType,
    amountPaise: recoveryCase.amountPaise,
    currency: recoveryCase.currency,
    paymentStatus: recoveryCase.paymentStatus,
    paymentMethod: recoveryCase.paymentMethod,
    failureReasonRaw: recoveryCase.failureReasonRaw,
    failureCategory: recoveryCase.failureCategory,
    normalizationSource: recoveryCase.normalizationSource,
    normalizationConfidence: recoveryCase.normalizationConfidence,
    normalizationEvidence: parseEvidence(recoveryCase.normalizationEvidenceJson),
    contextState: recoveryCase.contextState,
    contextIssues: parseStringArray(recoveryCase.contextIssuesJson),
    contradictionFlags: parseStringArray(recoveryCase.contradictionFlagsJson),
    safetyFlags: parseStringArray(recoveryCase.safetyFlagsJson),
    lifecycleStatus: recoveryCase.lifecycleStatus,
    createdAt: recoveryCase.createdAt.toISOString(),
    normalizedAt: recoveryCase.normalizedAt?.toISOString() ?? null
  };
}
