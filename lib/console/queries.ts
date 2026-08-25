import { db } from "@/lib/db";
import { getMerchantPolicy } from "@/lib/console/policy";
import { buildCounterfactualExplanation, runRecoverySimulation, type SimulationInput } from "@/lib/simulation/recovery-simulation";
import type { ConsoleActivity, ConsoleApproval, ConsoleCase, ConsoleCaseDetail, ConsoleDecision, ConsoleMerchant, ConsoleOverview, ConsolePolicyRule, ConsoleSnapshot } from "@/lib/console/types";

const DEFAULT_MERCHANT_ID = "demo-merchant";

function parseArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function parseRecord(value: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function iso(value: Date | null | undefined) {
  return value?.toISOString() ?? null;
}

function mapDecision(decision: {
  id: string;
  provider: string;
  mode: string;
  status: string;
  model: string | null;
  recoverabilityScore: number;
  priority: string;
  recommendedAction: string;
  contactStrategy: string;
  requiresHumanApproval: boolean;
  confidence: number;
  reasonCodesJson: string;
  evidenceFieldsJson: string;
  missingInformationJson: string;
  explanation: string;
  alternativesJson: string;
  validationIssuesJson: string | null;
  createdAt: Date;
}): ConsoleDecision {
  let alternatives: Array<{ action: string; rejectedBecause: string[] }> = [];
  try {
    const parsed: unknown = JSON.parse(decision.alternativesJson);
    if (Array.isArray(parsed)) alternatives = parsed.filter((item): item is { action: string; rejectedBecause: string[] } => Boolean(item) && typeof item === "object" && typeof (item as { action?: unknown }).action === "string");
  } catch {
    alternatives = [];
  }
  return {
    id: decision.id,
    provider: decision.provider,
    mode: decision.mode,
    status: decision.status,
    model: decision.model,
    recoverabilityScore: decision.recoverabilityScore,
    priority: decision.priority,
    recommendedAction: decision.recommendedAction,
    contactStrategy: decision.contactStrategy,
    requiresHumanApproval: decision.requiresHumanApproval,
    confidence: decision.confidence,
    reasonCodes: parseArray(decision.reasonCodesJson),
    evidenceFields: parseArray(decision.evidenceFieldsJson),
    missingInformation: parseArray(decision.missingInformationJson),
    explanation: decision.explanation,
    alternatives,
    validationIssues: parseArray(decision.validationIssuesJson),
    createdAt: decision.createdAt.toISOString()
  };
}

function mapPolicyRule(rule: { id: string; ruleId: string; agentDecisionId: string; result: string; observedValueJson: string; explanation: string; createdAt: Date }): ConsolePolicyRule {
  let observedValue: unknown = rule.observedValueJson;
  try {
    observedValue = JSON.parse(rule.observedValueJson);
  } catch {
    // Keep the raw value only when an older record is not valid JSON.
  }
  return { id: rule.ruleId, result: rule.result, observedValue, explanation: rule.explanation, createdAt: rule.createdAt.toISOString() };
}

function mapAction(action: {
  id: string;
  actionType: string;
  actionVersion: string;
  policyOutcome: string;
  status: string;
  provider: string | null;
  providerReference: string | null;
  providerPaymentLinkId: string | null;
  providerShortUrl: string | null;
  providerStatus: string | null;
  lastProviderErrorCode: string | null;
  lastProviderErrorMessage: string | null;
  executionAttemptCount: number;
  executionStartedAt: Date | null;
  executedAt: Date | null;
  failedAt: Date | null;
  reconciliationRequiredAt: Date | null;
  source: string;
  operatorReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ConsoleCase["action"] {
  return {
    id: action.id,
    actionType: action.actionType,
    actionVersion: action.actionVersion,
    policyOutcome: action.policyOutcome,
    status: action.status,
    provider: action.provider,
    providerReference: action.providerReference,
    providerPaymentLinkId: action.providerPaymentLinkId,
    providerShortUrl: action.providerShortUrl,
    providerStatus: action.providerStatus,
    lastProviderErrorCode: action.lastProviderErrorCode,
    lastProviderErrorMessage: action.lastProviderErrorMessage,
    executionAttemptCount: action.executionAttemptCount,
    executionStartedAt: iso(action.executionStartedAt),
    executedAt: iso(action.executedAt),
    failedAt: iso(action.failedAt),
    reconciliationRequiredAt: iso(action.reconciliationRequiredAt),
    source: action.source,
    operatorReason: action.operatorReason,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString()
  };
}

function mapApproval(approval: {
  id: string;
  recoveryCaseId: string;
  requestedActionType: string;
  modifiedActionType: string | null;
  requestedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionReason: string | null;
  status: string;
  recoveryAction: { id: string; status: string; policyOutcome: string };
  recoveryCase: { externalEventId: string; amountPaise: number };
  agentDecision: { confidence: number };
}, policyRuleIds: string[] = []): ConsoleApproval {
  return {
    id: approval.id,
    caseId: approval.recoveryCaseId,
    externalEventId: approval.recoveryCase.externalEventId,
    amountPaise: approval.recoveryCase.amountPaise,
    requestedActionType: approval.requestedActionType,
    modifiedActionType: approval.modifiedActionType,
    actionId: approval.recoveryAction.id,
    actionStatus: approval.recoveryAction.status,
    decisionConfidence: approval.agentDecision.confidence,
    policyOutcome: approval.recoveryAction.policyOutcome,
    policyRuleIds,
    reason: approval.decisionReason ?? "Policy requires a human decision before provider execution.",
    requestedAt: approval.requestedAt.toISOString(),
    decidedAt: iso(approval.decidedAt),
    decidedBy: approval.decidedBy,
    status: approval.status
  };
}

function safeMetadata(value: string | null): Record<string, unknown> {
  const parsed = parseRecord(value);
  const allowed = ["category", "source", "confidence", "outcome", "status", "transition", "actionId", "providerPaymentLinkId", "providerReference", "approvalRequestId", "decisionId", "triggeredRuleIds", "recommendedAction", "requestedAction", "operatorReason"];
  return Object.fromEntries(allowed.filter((key) => key in parsed).map((key) => [key, parsed[key]]));
}

function mapCase(recoveryCase: {
  id: string;
  merchantId: string;
  externalEventId: string;
  caseType: string;
  amountPaise: number;
  currency: string;
  paymentStatus: string;
  paymentMethod: string | null;
  failureReasonRaw: string | null;
  failureCategory: string | null;
  normalizationSource: string | null;
  normalizationConfidence: number | null;
  normalizationEvidenceJson: string | null;
  inputState: string;
  contextState: string | null;
  contextIssuesJson: string | null;
  contradictionFlagsJson: string | null;
  safetyFlagsJson: string | null;
  lifecycleStatus: string;
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  checkoutVisits: number | null;
  alreadyPaid: boolean;
  disputeActive: boolean;
  createdAt: Date;
  normalizedAt: Date | null;
  agentDecisions: Parameters<typeof mapDecision>[0][];
  policyEvaluations: Parameters<typeof mapPolicyRule>[0][];
  recoveryActions: Array<Parameters<typeof mapAction>[0] & { approvalRequest: Parameters<typeof mapApproval>[0] | null }>;
  approvalRequests: Parameters<typeof mapApproval>[0][];
}): ConsoleCase {
  const decisionRecord = recoveryCase.agentDecisions[0];
  const decision = decisionRecord ? mapDecision(decisionRecord) : null;
  const actionRecord = recoveryCase.recoveryActions[0];
  const action = actionRecord ? mapAction(actionRecord) : null;
  const policyRules = decision
    ? recoveryCase.policyEvaluations.filter((rule) => rule.agentDecisionId === decision.id).slice(-9).map(mapPolicyRule)
    : [];
  const approvalRecord = actionRecord?.approvalRequest ?? recoveryCase.approvalRequests[0] ?? null;
  const approval = approvalRecord
    ? mapApproval(approvalRecord, policyRules.filter((rule) => rule.result === "TRIGGERED").map((rule) => rule.id))
    : null;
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
    normalizationEvidence: parseArray(recoveryCase.normalizationEvidenceJson),
    inputState: recoveryCase.inputState,
    contextState: recoveryCase.contextState,
    contextIssues: parseArray(recoveryCase.contextIssuesJson),
    contradictionFlags: parseArray(recoveryCase.contradictionFlagsJson),
    safetyFlags: parseArray(recoveryCase.safetyFlagsJson),
    lifecycleStatus: recoveryCase.lifecycleStatus,
    previousAttempts: recoveryCase.previousAttempts,
    successfulPaymentCount: recoveryCase.successfulPaymentCount,
    remindersSent: recoveryCase.remindersSent,
    checkoutVisits: recoveryCase.checkoutVisits,
    alreadyPaid: recoveryCase.alreadyPaid,
    disputeActive: recoveryCase.disputeActive,
    createdAt: recoveryCase.createdAt.toISOString(),
    normalizedAt: iso(recoveryCase.normalizedAt),
    decision,
    policyOutcome: action?.policyOutcome ?? null,
    policyRules,
    action,
    approval
  };
}

function simulationInput(recoveryCase: ConsoleCase): SimulationInput {
  return {
    caseFingerprint: recoveryCase.id,
    amountPaise: recoveryCase.amountPaise,
    caseType: recoveryCase.caseType,
    failureCategory: recoveryCase.failureCategory,
    contextState: recoveryCase.contextState,
    previousAttempts: recoveryCase.previousAttempts,
    successfulPaymentCount: recoveryCase.successfulPaymentCount,
    remindersSent: recoveryCase.remindersSent,
    checkoutVisits: recoveryCase.checkoutVisits,
    alreadyPaid: recoveryCase.alreadyPaid,
    disputeActive: recoveryCase.disputeActive,
    contradictionFlags: recoveryCase.contradictionFlags,
    safetyFlags: recoveryCase.safetyFlags,
    selectedAction: recoveryCase.decision?.recommendedAction ?? null,
    policyOutcome: recoveryCase.policyOutcome,
    decisionReasonCodes: recoveryCase.decision?.reasonCodes ?? [],
    decisionEvidenceFields: recoveryCase.decision?.evidenceFields ?? []
  };
}

export function buildOverview(cases: ConsoleCase[]): ConsoleOverview {
  const executed = cases.filter((item) => item.action?.status === "EXECUTED");
  const active = cases.filter((item) => !["EXCEPTION", "DUPLICATE_IGNORED"].includes(item.lifecycleStatus));
  const awaitingApproval = cases.filter((item) => item.approval?.status === "PENDING" || item.action?.status === "REQUIRES_APPROVAL");
  const blockedSuppressed = cases.filter((item) => ["BLOCK", "SUPPRESS"].includes(item.policyOutcome ?? "") || ["BLOCKED", "SUPPRESSED"].includes(item.action?.status ?? ""));
  const exceptions = cases.filter((item) => item.lifecycleStatus === "EXCEPTION" || ["FAILED", "RECONCILIATION_REQUIRED", "EXCEPTION"].includes(item.action?.status ?? ""));
  const revenueAtRiskPaise = active.filter((item) => item.action?.status !== "EXECUTED" && !item.alreadyPaid).reduce((sum, item) => sum + item.amountPaise, 0);
  const policyEligible = cases.filter((item) => item.policyOutcome === "ALLOW_AUTO" || ["ELIGIBLE", "APPROVED", "EXECUTED"].includes(item.action?.status ?? ""));

  return {
    revenueAtRiskPaise,
    totalActiveCases: active.length,
    readyForAnalysis: cases.filter((item) => item.contextState === "READY_FOR_ANALYSIS").length,
    awaitingApproval: awaitingApproval.length,
    blockedSuppressed: blockedSuppressed.length,
    executedTestActions: executed.filter((item) => item.action?.provider === "RAZORPAY").length,
    exceptions: exceptions.length,
    funnel: [
      { label: "Detected", value: cases.length },
      { label: "Valid", value: cases.filter((item) => item.inputState === "VALID").length },
      { label: "Analyzed", value: cases.filter((item) => item.decision !== null).length },
      { label: "Policy Eligible", value: policyEligible.length },
      { label: "Actioned", value: executed.length }
    ]
  };
}

async function loadCases(merchantId: string) {
  const records = await db.recoveryCase.findMany({
    where: { merchantId },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      agentDecisions: { orderBy: { createdAt: "desc" } },
      policyEvaluations: { orderBy: { createdAt: "asc" } },
      recoveryActions: { orderBy: { createdAt: "desc" }, include: { approvalRequest: { include: { recoveryCase: { select: { externalEventId: true, amountPaise: true } }, recoveryAction: { select: { id: true, status: true, policyOutcome: true } }, agentDecision: { select: { confidence: true } } } } } },
      approvalRequests: { orderBy: { requestedAt: "desc" }, include: { recoveryCase: { select: { externalEventId: true, amountPaise: true } }, recoveryAction: { select: { id: true, status: true, policyOutcome: true } }, agentDecision: { select: { confidence: true } } } }
    }
  });
  return records.map(mapCase);
}

async function loadApprovals(merchantId: string): Promise<ConsoleApproval[]> {
  const approvals = await db.approvalRequest.findMany({
    where: { recoveryCase: { merchantId } },
    orderBy: { requestedAt: "desc" },
    take: 100,
    include: {
      recoveryCase: { select: { externalEventId: true, amountPaise: true } },
      recoveryAction: { select: { id: true, status: true, policyOutcome: true } },
      agentDecision: { select: { confidence: true } }
    }
  });
  return approvals.map((approval) => mapApproval(approval));
}

function buildUnrequestedApproval(item: ConsoleCase): ConsoleApproval | null {
  if (item.action?.status !== "REQUIRES_APPROVAL" || item.approval) return null;
  return {
    id: item.action.id,
    caseId: item.id,
    externalEventId: item.externalEventId,
    amountPaise: item.amountPaise,
    requestedActionType: item.action.actionType,
    modifiedActionType: null,
    actionId: item.action.id,
    actionStatus: item.action.status,
    decisionConfidence: item.decision?.confidence ?? 0,
    policyOutcome: item.action.policyOutcome,
    policyRuleIds: item.policyRules.filter((rule) => rule.result === "TRIGGERED").map((rule) => rule.id),
    reason: "Policy requires a human decision before provider execution. The approval request has not been opened yet.",
    requestedAt: item.action.createdAt,
    decidedAt: null,
    decidedBy: null,
    status: "NOT_REQUESTED"
  };
}

async function loadActivity(merchantId: string, caseId?: string): Promise<ConsoleActivity[]> {
  const events = await db.auditEvent.findMany({
    where: { merchantId, ...(caseId ? { recoveryCaseId: caseId } : {}) },
    orderBy: { createdAt: "desc" },
    take: caseId ? 100 : 15,
    include: { recoveryCase: { select: { id: true, externalEventId: true } } }
  });
  return events.map((event) => ({
    id: event.id,
    eventType: event.eventType,
    message: event.message,
    caseId: event.recoveryCaseId,
    caseLabel: event.recoveryCase?.externalEventId ?? null,
    metadata: safeMetadata(event.metadataJson),
    createdAt: event.createdAt.toISOString()
  }));
}

export async function getConsoleSnapshot(merchantId = DEFAULT_MERCHANT_ID): Promise<ConsoleSnapshot> {
  const [merchant, cases, approvals, recentActivity] = await Promise.all([
    getMerchantPolicy(merchantId),
    loadCases(merchantId),
    loadApprovals(merchantId),
    loadActivity(merchantId)
  ]);
  const approvalQueue = [...approvals, ...cases.map(buildUnrequestedApproval).filter((item): item is ConsoleApproval => item !== null)].sort((left, right) => right.requestedAt.localeCompare(left.requestedAt));
  return { merchant, cases, approvals: approvalQueue, overview: buildOverview(cases), recentActivity };
}

export async function getConsoleCaseDetail(caseId: string, seed = "m6-default"): Promise<ConsoleCaseDetail> {
  const records = await db.recoveryCase.findUnique({
    where: { id: caseId },
    include: {
      agentDecisions: { orderBy: { createdAt: "desc" } },
      policyEvaluations: { orderBy: { createdAt: "asc" } },
      recoveryActions: { orderBy: { createdAt: "desc" }, include: { approvalRequest: { include: { recoveryCase: { select: { externalEventId: true, amountPaise: true } }, recoveryAction: { select: { id: true, status: true, policyOutcome: true } }, agentDecision: { select: { confidence: true } } } } } },
      approvalRequests: { orderBy: { requestedAt: "desc" }, include: { recoveryCase: { select: { externalEventId: true, amountPaise: true } }, recoveryAction: { select: { id: true, status: true, policyOutcome: true } }, agentDecision: { select: { confidence: true } } } }
    }
  });
  if (!records) throw new Error("RECOVERY_CASE_NOT_FOUND");
  const mapped = mapCase(records);
  const input = simulationInput(mapped);
  const simulation = runRecoverySimulation(input, seed);
  return {
    case: mapped,
    auditTimeline: await loadActivity(records.merchantId, records.id),
    simulation,
    counterfactual: buildCounterfactualExplanation(input, simulation)
  };
}
