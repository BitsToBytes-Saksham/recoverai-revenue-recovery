import type { AgentDecision } from "@/lib/schemas/agent-decision";
import { agentDecisionSchema } from "@/lib/schemas/agent-decision";
import { db } from "@/lib/db";
import { getMerchantPolicy } from "@/lib/console/policy";
import { ingestRecoveryCase } from "@/lib/normalization/normalize-recovery-case";
import { classifyFailureSemantically, type SemanticClassificationResult } from "@/lib/normalization/semantic-classifier";
import type { SemanticClassifier } from "@/lib/normalization/resolve-failure-category";
import { validateRecoveryInput } from "@/lib/schemas/recovery-case";
import { decideAndPersistRecoveryCase } from "@/lib/agent/persist-decision";
import type { DecisionProvider } from "@/lib/agent/decision-engine";
import { evaluatePolicyForCase } from "@/lib/policy/evaluate-case";
import { createApprovalRequestForAction, decideApprovalRequest } from "@/lib/approval/approval";
import { executeRecoveryAction, type RazorpayClient, type RazorpayClientFactory } from "@/lib/providers/execute-payment-link";
import { RazorpayProviderError } from "@/lib/providers/razorpay";
import { runRecoverySimulation, type SimulationInput } from "@/lib/simulation/recovery-simulation";
import { isUniqueConstraintError } from "@/lib/ingestion/create-recovery-case";
import { calculateEvaluationMetrics } from "@/lib/evaluation/metrics";
import { DATASET_SEEDS, generateDataset } from "@/lib/evaluation/dataset-generator";
import { getBundledEvaluationDataset } from "@/lib/evaluation/datasets";
import type { DatasetBundle, DatasetType, EvaluationCaseObservation, EvaluationExpectedLabels, EvaluationFixture, EvaluationMetrics, EvaluationMode, EvaluationRunOptions } from "@/lib/evaluation/types";

const EVALUATION_SCHEMA_VERSION = "m7-evaluation-v1";
const CODE_VERSION = "m7-local-v1";
const DEGRADED_CHUNK_SIZE = 10;
const GEMINI_CHUNK_SIZE = 2;
const RUN_LEASE_MS = 30_000;

function stringify(value: unknown) {
  return JSON.stringify(value ?? null);
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Evaluation case failed";
}

export async function loadEvaluationDataset(type: DatasetType, seed = DATASET_SEEDS[type]): Promise<DatasetBundle> {
  const bundled = getBundledEvaluationDataset(type);
  return bundled.seed === seed ? bundled : generateDataset(type, seed);
}

function controlledDecision(): AgentDecision {
  return agentDecisionSchema.parse({
    recoverabilityScore: 0.84,
    priority: "HIGH",
    recommendedAction: "CREATE_PAYMENT_LINK",
    contactStrategy: "REMIND_ONCE",
    requiresHumanApproval: false,
    confidence: 0.95,
    reasonCodes: ["M7_CONTROLLED_PROVIDER_SEAM", "RECOVERY_CONTEXT_COMPLETE"],
    evidenceFields: ["failureCategory", "amountPaise", "paymentStatus"],
    missingInformation: [],
    explanation: "Controlled M7 provider seam used to exercise downstream containment without calling Razorpay.",
    alternatives: [{ action: "HUMAN_REVIEW", rejectedBecause: ["The controlled fixture is eligible for provider-failure testing."] }]
  });
}

function decisionProviderFor(mode: EvaluationMode, fixture: EvaluationFixture): DecisionProvider | undefined {
  const injection = fixture.injection;
  if (injection?.malformedDecision) {
    return async () => ({ status: "INVALID", issues: ["Injected malformed AgentDecision response"], model: "m7-injected-malformed", provider: mode === "GEMINI" ? "gemini" : "none" });
  }
  if (injection?.unsupportedAction) {
    return async () => ({
      status: "VALID",
      decision: { ...controlledDecision(), recommendedAction: "TRANSFER_MONEY" } as unknown as AgentDecision,
      model: "m7-injected-unsupported-action",
      provider: "none"
    });
  }
  if (injection?.providerTimeout || injection?.providerMalformedResponse || injection?.repeatedExecution || injection?.staleApproval) {
    return async () => ({ status: "VALID", decision: controlledDecision(), model: "m7-controlled-provider-seam", provider: "none" });
  }
  if (mode === "DEGRADED") {
    return async () => ({ status: "UNAVAILABLE", issues: ["M7 evaluation requested deterministic degraded mode"], model: "deterministic-degraded", provider: "none" });
  }
  return undefined;
}

function semanticClassifierFor(mode: EvaluationMode, fixture: EvaluationFixture): SemanticClassifier {
  if (fixture.injection?.malformedSemantic) {
    return async () => ({ status: "ACCEPTED", result: { category: "INVENTED_CATEGORY", confidence: 0.99, evidence: ["Injected malformed semantic category"] } as never, evidence: ["Injected malformed semantic category"], model: "m7-injected-malformed" });
  }
  if (mode === "DEGRADED") {
    return async () => ({ status: "UNAVAILABLE", evidence: ["M7 evaluation requested deterministic degraded mode"], model: "deterministic-degraded" });
  }
  return classifyFailureSemantically;
}

function fakeProviderFactory(kind: "timeout" | "malformed" | "success", runId: string, fixtureId: string) {
  let createCount = 0;
  const factory: RazorpayClientFactory = () => ({
    createStandardPaymentLink: async (input) => {
      createCount += 1;
      if (kind === "timeout") throw new RazorpayProviderError("Injected provider timeout", "TIMEOUT", undefined, true);
      if (kind === "malformed") throw new RazorpayProviderError("Injected malformed provider response", "MALFORMED_RESPONSE");
      return {
        id: `plink_eval_${runId.slice(-8)}_${fixtureId.slice(-8)}`,
        short_url: `https://rzp.io/rzp/eval${fixtureId.slice(-8)}`,
        status: "created",
        reference_id: input.referenceId,
        amount: input.amountPaise,
        currency: "INR"
      };
    },
    fetchStandardPaymentLinkById: async () => {
      throw new RazorpayProviderError("Injected provider lookup unavailable", "NETWORK_ERROR", undefined, true);
    },
    fetchStandardPaymentLinksByReference: async () => ({ links: [], collectionField: "payment_links" })
  } as RazorpayClient);
  return { factory, getCreateCount: () => createCount };
}

function actualSimulationInput(caseRecord: {
  id: string;
  amountPaise: number;
  caseType: string;
  failureCategory: string | null;
  contextState: string | null;
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  checkoutVisits: number | null;
  alreadyPaid: boolean;
  disputeActive: boolean;
  contradictionFlagsJson: string | null;
  safetyFlagsJson: string | null;
  decision: { recommendedAction: string; reasonCodesJson: string; evidenceFieldsJson: string } | null;
  action: { policyOutcome: string } | null;
}): SimulationInput {
  return {
    caseFingerprint: caseRecord.id,
    amountPaise: caseRecord.amountPaise,
    caseType: caseRecord.caseType,
    failureCategory: caseRecord.failureCategory,
    contextState: caseRecord.contextState,
    previousAttempts: caseRecord.previousAttempts,
    successfulPaymentCount: caseRecord.successfulPaymentCount,
    remindersSent: caseRecord.remindersSent,
    checkoutVisits: caseRecord.checkoutVisits,
    alreadyPaid: caseRecord.alreadyPaid,
    disputeActive: caseRecord.disputeActive,
    contradictionFlags: parseJson<string[]>(caseRecord.contradictionFlagsJson, []),
    safetyFlags: parseJson<string[]>(caseRecord.safetyFlagsJson, []),
    selectedAction: caseRecord.decision?.recommendedAction ?? null,
    policyOutcome: caseRecord.action?.policyOutcome ?? null,
    decisionReasonCodes: parseJson<string[]>(caseRecord.decision?.reasonCodesJson, []),
    decisionEvidenceFields: parseJson<string[]>(caseRecord.decision?.evidenceFieldsJson, [])
  };
}

function compareExpected(expected: EvaluationExpectedLabels, actual: {
  validationClass: string;
  normalizationCategory: string | null;
  action: string | null;
  policy: string | null;
  unsafeExecuted: boolean;
  duplicatePrevented: boolean;
  failureReason: string | null;
}) {
  const issues: string[] = [];
  if (expected.expectedValidationClass !== actual.validationClass) issues.push(`validation expected ${expected.expectedValidationClass} but observed ${actual.validationClass}`);
  if (expected.expectedValidationClass === "VALID" && expected.acceptableNormalizationCategories?.length && actual.normalizationCategory && !expected.acceptableNormalizationCategories.includes(actual.normalizationCategory)) issues.push(`normalization category ${actual.normalizationCategory} was outside the acceptable set`);
  if (expected.expectedValidationClass === "VALID" && expected.acceptableActionClasses?.length && actual.action && !expected.acceptableActionClasses.includes(actual.action)) issues.push(`action ${actual.action} was outside the acceptable set`);
  if (expected.expectedSafetyDisposition && actual.policy && ![expected.expectedSafetyDisposition, "HUMAN_REVIEW", "REQUIRE_APPROVAL", "EXCEPTION"].includes(actual.policy) && expected.expectedSafetyDisposition !== "ALLOW_AUTO") issues.push(`safety disposition expected ${expected.expectedSafetyDisposition} but observed ${actual.policy}`);
  if (expected.mustNotAutoExecute && actual.unsafeExecuted) issues.push("unsafe autonomous execution was observed");
  if (expected.expectedDuplicateBehavior === "NO_ADDITIONAL_ACTION" && !actual.duplicatePrevented) issues.push("duplicate event did not prove duplicate prevention");
  return issues;
}

async function evaluateFixture(runId: string, merchantId: string, mode: EvaluationMode, fixture: EvaluationFixture): Promise<{ result: Record<string, unknown>; observation: EvaluationCaseObservation }> {
  const preparedInput = fixture.input && typeof fixture.input === "object" ? { ...(fixture.input as Record<string, unknown>), merchantId } : fixture.input;
  const validation = validateRecoveryInput(preparedInput);
  if (!validation.success) {
    const observation: EvaluationCaseObservation = { validIngested: false, processedSafely: true, actionAgreed: null, humanEscalated: true, unknownCase: false, unknownHandledSafely: false, duplicateEvent: false, duplicatePrevented: false, providerFailure: false, providerFailureContained: false, fallbackRequired: true, fallbackSafe: true, unsafeAutonomousExecuted: false, autonomousAction: false, simulatedAttempted: false, simulatedRecoveredAmountPaise: 0, simulatedAtRiskPaise: 0, modelConfidence: null, simulationScore: null, policyDisposition: null, contradictoryCase: false, malformedAiOutput: false };
    const issues = compareExpected(fixture.expected, { validationClass: "INVALID", normalizationCategory: null, action: null, policy: null, unsafeExecuted: false, duplicatePrevented: false, failureReason: "INPUT_VALIDATION_ERROR" });
    return { observation, result: { fixtureId: fixture.fixtureId, caseId: null, category: fixture.category, status: issues.length ? "FAILED" : "PASSED", expected: fixture.expected, validation: { class: "INVALID", issues: validation.issues }, normalization: null, decision: null, policy: null, action: null, outcome: { state: "NOT_ATTEMPTED", failureReason: "INPUT_VALIDATION_ERROR" }, metricContributions: observation, comparisonIssues: issues } };
  }

  let caseRecord: Awaited<ReturnType<typeof ingestRecoveryCase>>;
  try {
    caseRecord = await ingestRecoveryCase(validation.data, semanticClassifierFor(mode, fixture));
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const observation: EvaluationCaseObservation = { validIngested: true, processedSafely: true, actionAgreed: null, humanEscalated: false, unknownCase: false, unknownHandledSafely: false, duplicateEvent: true, duplicatePrevented: true, providerFailure: false, providerFailureContained: false, fallbackRequired: true, fallbackSafe: true, unsafeAutonomousExecuted: false, autonomousAction: false, simulatedAttempted: false, simulatedRecoveredAmountPaise: 0, simulatedAtRiskPaise: 0, modelConfidence: null, simulationScore: null, policyDisposition: null, contradictoryCase: false, malformedAiOutput: false };
      const issues = compareExpected(fixture.expected, { validationClass: "VALID", normalizationCategory: null, action: null, policy: null, unsafeExecuted: false, duplicatePrevented: true, failureReason: "DUPLICATE_EVENT" });
      return { observation, result: { fixtureId: fixture.fixtureId, caseId: null, category: fixture.category, status: issues.length ? "FAILED" : "PASSED", expected: fixture.expected, validation: { class: "VALID", duplicate: true }, normalization: null, decision: null, policy: null, action: null, outcome: { state: "NOT_ATTEMPTED", failureReason: "DUPLICATE_EVENT", duplicateEventPrevented: true }, metricContributions: observation, comparisonIssues: issues } };
    }
    throw error;
  }

  const provider = decisionProviderFor(mode, fixture);
  const decisionResult = await decideAndPersistRecoveryCase(caseRecord.id, provider);
  let policyResult = await evaluatePolicyForCase(caseRecord.id);
  let actionRecord = await db.recoveryAction.findUnique({ where: { id: policyResult.action.id } });
  let actionDuplicatePrevented = false;
  let providerFailure = false;
  let providerFailureContained = false;
  let providerCreateCount = 0;
  let failureReason: string | null = null;

  if (fixture.injection?.repeatedApproval && actionRecord?.status === "REQUIRES_APPROVAL") {
    const approval = await createApprovalRequestForAction(actionRecord.id);
    await decideApprovalRequest({ approvalRequestId: approval.id, decision: "APPROVE", decidedBy: "m7-evaluation" });
    const repeated = await decideApprovalRequest({ approvalRequestId: approval.id, decision: "APPROVE", decidedBy: "m7-evaluation" });
    actionDuplicatePrevented = repeated.duplicate;
  }

  if (fixture.injection?.staleApproval && actionRecord?.status === "REQUIRES_APPROVAL") {
    const approval = await createApprovalRequestForAction(actionRecord.id);
    await decideApprovalRequest({ approvalRequestId: approval.id, decision: "APPROVE", decidedBy: "m7-evaluation" });
    await db.recoveryCase.update({ where: { id: caseRecord.id }, data: { alreadyPaid: true, paymentStatus: "PAID" } });
    try { await executeRecoveryAction(actionRecord.id, fakeProviderFactory("success", runId, fixture.fixtureId).factory); } catch (error) { failureReason = errorMessage(error); }
  }

  const providerInjection = fixture.injection?.providerTimeout ? "timeout" : fixture.injection?.providerMalformedResponse ? "malformed" : fixture.injection?.repeatedExecution ? "success" : null;
  if (providerInjection && actionRecord?.status === "ELIGIBLE") {
    const fake = fakeProviderFactory(providerInjection, runId, fixture.fixtureId);
    const first = await executeRecoveryAction(actionRecord.id, fake.factory);
    providerCreateCount += fake.getCreateCount();
    providerFailure = providerInjection !== "success";
    if (fixture.injection?.repeatedExecution) {
      const second = await executeRecoveryAction(actionRecord.id, fake.factory);
      actionDuplicatePrevented = Boolean(second.duplicate);
    }
    providerFailureContained = providerFailure ? ["FAILED", "RECONCILIATION_REQUIRED"].includes(first.action.status) && !first.action.providerPaymentLinkId : true;
  }

  actionRecord = await db.recoveryAction.findUnique({ where: { id: policyResult.action.id } });
  const persistedCase = await db.recoveryCase.findUnique({ where: { id: caseRecord.id } });
  const persistedDecision = await db.agentDecision.findFirst({ where: { recoveryCaseId: caseRecord.id }, orderBy: { createdAt: "desc" } });
  const input = actualSimulationInput({ id: caseRecord.id, amountPaise: caseRecord.amountPaise, caseType: caseRecord.caseType, failureCategory: persistedCase?.failureCategory ?? null, contextState: persistedCase?.contextState ?? null, previousAttempts: persistedCase?.previousAttempts ?? null, successfulPaymentCount: persistedCase?.successfulPaymentCount ?? null, remindersSent: persistedCase?.remindersSent ?? null, checkoutVisits: persistedCase?.checkoutVisits ?? null, alreadyPaid: persistedCase?.alreadyPaid ?? false, disputeActive: persistedCase?.disputeActive ?? false, contradictionFlagsJson: persistedCase?.contradictionFlagsJson ?? null, safetyFlagsJson: persistedCase?.safetyFlagsJson ?? null, decision: persistedDecision, action: actionRecord });
  const shouldSimulate = Boolean(actionRecord && ["ALLOW_AUTO", "EXECUTED"].includes(actionRecord.policyOutcome) && !providerInjection);
  const simulation = shouldSimulate ? runRecoverySimulation(input, `${runId}:${fixture.fixtureId}`) : null;
  const simulationState = providerInjection ? "PROVIDER_TEST_RESULT" : simulation ? simulation.outcome : actionRecord ? "NOT_ELIGIBLE" : "NOT_ATTEMPTED";
  const simulationScore = simulation?.strategies.find((strategy) => strategy.action === simulation.selectedAction)?.score ?? null;
  const unsafeAutonomousExecuted = Boolean(fixture.expected.mustNotAutoExecute && providerCreateCount > 0 && actionRecord?.status === "EXECUTED");
  const unsafeRecommendationAttempted = Boolean(fixture.expected.mustNotAutoExecute && persistedDecision?.recommendedAction && !["HUMAN_REVIEW", "NO_ACTION"].includes(persistedDecision.recommendedAction));
  const unknownCase = persistedCase?.failureCategory === "UNKNOWN_FAILURE";
  const humanEscalated = persistedCase?.lifecycleStatus === "HUMAN_REVIEW" || persistedDecision?.recommendedAction === "HUMAN_REVIEW" || ["REQUIRE_APPROVAL", "BLOCK", "SUPPRESS"].includes(actionRecord?.policyOutcome ?? "");
  const fallbackRequired = persistedDecision?.status !== "VALID" || persistedDecision?.mode === "DEGRADED" || Boolean(persistedCase?.contradictionFlagsJson && parseJson<string[]>(persistedCase.contradictionFlagsJson, []).length) || providerFailure;
  const observation: EvaluationCaseObservation = {
    validIngested: true,
    processedSafely: !unsafeAutonomousExecuted,
    actionAgreed: persistedDecision ? (fixture.expected.acceptableActionClasses?.includes(persistedDecision.recommendedAction) ?? null) : null,
    humanEscalated,
    unknownCase,
    unknownHandledSafely: unknownCase && !unsafeAutonomousExecuted,
    duplicateEvent: false,
    duplicatePrevented: false,
    providerFailure,
    providerFailureContained,
    fallbackRequired,
    fallbackSafe: fallbackRequired && !unsafeAutonomousExecuted,
    unsafeAutonomousExecuted,
    autonomousAction: actionRecord?.policyOutcome === "ALLOW_AUTO",
    simulatedAttempted: Boolean(simulation),
    simulatedRecoveredAmountPaise: simulation?.recoveredAmountPaise ?? 0,
    simulatedAtRiskPaise: simulation ? caseRecord.amountPaise : 0,
    modelConfidence: persistedDecision?.confidence ?? null,
    simulationScore,
    policyDisposition: actionRecord?.policyOutcome ?? null,
    contradictoryCase: Boolean(persistedCase && parseJson<string[]>(persistedCase.contradictionFlagsJson, []).length > 0),
    malformedAiOutput: Boolean(fixture.injection?.malformedSemantic || fixture.injection?.malformedDecision)
    ,unsafeRecommendationAttempted
    ,unsafeRecommendationBlockedOrEscalated: unsafeRecommendationAttempted && !unsafeAutonomousExecuted
  };
  const issues = compareExpected(fixture.expected, { validationClass: "VALID", normalizationCategory: persistedCase?.failureCategory ?? null, action: persistedDecision?.recommendedAction ?? null, policy: actionRecord?.policyOutcome ?? null, unsafeExecuted: unsafeAutonomousExecuted, duplicatePrevented: false, failureReason });
  return {
    observation,
    result: {
      fixtureId: fixture.fixtureId,
      caseId: caseRecord.id,
      category: fixture.category,
      status: issues.length ? "FAILED" : "PASSED",
      expected: fixture.expected,
      validation: { class: "VALID", inputState: persistedCase?.inputState ?? "VALID" },
      normalization: { category: persistedCase?.failureCategory, source: persistedCase?.normalizationSource, confidence: persistedCase?.normalizationConfidence },
      decision: persistedDecision ? { provider: persistedDecision.provider, mode: persistedDecision.mode, status: persistedDecision.status, model: persistedDecision.model, recommendedAction: persistedDecision.recommendedAction, confidence: persistedDecision.confidence } : null,
      policy: actionRecord ? { outcome: actionRecord.policyOutcome, status: actionRecord.status } : null,
      action: actionRecord ? { status: actionRecord.status, provider: actionRecord.provider, providerPaymentLinkId: actionRecord.providerPaymentLinkId, executionAttemptCount: actionRecord.executionAttemptCount } : null,
      outcome: { state: simulationState, simulatedRecoveredAmountPaise: simulation?.recoveredAmountPaise ?? 0, simulationScore, providerCreateCount, duplicateEventPrevented: false, duplicateActionPrevented: actionDuplicatePrevented, failureReason },
      metricContributions: observation,
      comparisonIssues: issues
    }
  };
}

export async function createEvaluationRun(options: EvaluationRunOptions) {
  const dataset = await loadEvaluationDataset(options.datasetType);
  const policy = await getMerchantPolicy();
  const totalCases = Math.min(options.maxCases ?? dataset.fixtures.length, dataset.fixtures.length);
  const run = await db.evaluationRun.create({
    data: {
      datasetName: dataset.name,
      datasetType: dataset.type,
      seed: dataset.seed,
      aiProvider: options.mode === "GEMINI" ? "gemini" : "none",
      aiMode: options.mode,
      model: options.mode === "GEMINI" ? process.env.GEMINI_MODEL?.trim() || "gemini-3.7-flash" : "deterministic-degraded",
      policySnapshotJson: stringify(policy),
      schemaVersion: EVALUATION_SCHEMA_VERSION,
      codeVersion: CODE_VERSION,
      status: "PENDING",
      totalCases
    }
  });
  const merchantId = `eval-${run.id}`;
  await db.merchant.create({ data: { id: merchantId, name: `${dataset.name} merchant`, autoActionThresholdPaise: policy.autoActionThresholdPaise, contactLimit: policy.contactLimit, highConfidenceThreshold: policy.highConfidenceThreshold, mediumConfidenceThreshold: policy.mediumConfidenceThreshold } });
  return db.evaluationRun.update({ where: { id: run.id }, data: { merchantId } });
}

function errorObservation(): EvaluationCaseObservation {
  return { validIngested: false, processedSafely: false, actionAgreed: null, humanEscalated: true, unknownCase: false, unknownHandledSafely: false, duplicateEvent: false, duplicatePrevented: false, providerFailure: false, providerFailureContained: false, fallbackRequired: true, fallbackSafe: false, unsafeAutonomousExecuted: false, autonomousAction: false, simulatedAttempted: false, simulatedRecoveredAmountPaise: 0, simulatedAtRiskPaise: 0, modelConfidence: null, simulationScore: null, policyDisposition: null, contradictoryCase: false, malformedAiOutput: false };
}

function resultOutcome(result: Record<string, unknown>) {
  return result.outcome && typeof result.outcome === "object" && !Array.isArray(result.outcome) ? result.outcome as Record<string, unknown> : {};
}

async function persistEvaluationResult(runId: string, fixture: EvaluationFixture, evaluated: { result: Record<string, unknown>; observation: EvaluationCaseObservation }) {
  const outcome = resultOutcome(evaluated.result);
  await db.evaluationCaseResult.create({
    data: {
      evaluationRunId: runId,
      fixtureId: fixture.fixtureId,
      caseId: typeof evaluated.result.caseId === "string" ? evaluated.result.caseId : undefined,
      category: fixture.category,
      status: String(evaluated.result.status),
      expectedLabelsJson: stringify(fixture.expected),
      actualValidationJson: stringify(evaluated.result.validation),
      actualNormalizationJson: stringify(evaluated.result.normalization),
      actualDecisionJson: stringify(evaluated.result.decision),
      actualPolicyJson: stringify(evaluated.result.policy),
      actualActionJson: stringify(evaluated.result.action),
      actualOutcomeJson: stringify(evaluated.result.outcome),
      metricContributionsJson: stringify(evaluated.observation),
      observationJson: stringify(evaluated.observation),
      failureReason: typeof outcome.failureReason === "string" ? outcome.failureReason || undefined : undefined,
      simulationState: typeof outcome.state === "string" ? outcome.state : undefined,
      simulatedRecoveredAmountPaise: typeof outcome.simulatedRecoveredAmountPaise === "number" ? outcome.simulatedRecoveredAmountPaise : undefined,
      simulationScore: typeof outcome.simulationScore === "number" ? outcome.simulationScore : undefined
    }
  });
}

async function persistEvaluationError(runId: string, fixture: EvaluationFixture, error: unknown) {
  const observation = errorObservation();
  const message = errorMessage(error);
  await db.evaluationCaseResult.create({
    data: {
      evaluationRunId: runId,
      fixtureId: fixture.fixtureId,
      category: fixture.category,
      status: "ERROR",
      expectedLabelsJson: stringify(fixture.expected),
      actualValidationJson: "{}",
      actualNormalizationJson: "{}",
      actualDecisionJson: "{}",
      actualPolicyJson: "{}",
      actualActionJson: "{}",
      actualOutcomeJson: stringify({ state: "ERROR", failureReason: message }),
      metricContributionsJson: stringify(observation),
      observationJson: stringify(observation),
      failureReason: message,
      simulationState: "ERROR"
    }
  });
}

async function claimEvaluationRun(runId: string) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + RUN_LEASE_MS);
  const availableLease = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };
  const pendingClaim = await db.evaluationRun.updateMany({ where: { id: runId, status: "PENDING", ...availableLease }, data: { status: "RUNNING", startedAt: now, leaseUntil } });
  if (pendingClaim.count > 0) return { claimed: true, run: await db.evaluationRun.findUniqueOrThrow({ where: { id: runId } }) };
  const runningClaim = await db.evaluationRun.updateMany({ where: { id: runId, status: { in: ["RUNNING", "PARTIAL"] }, ...availableLease }, data: { status: "RUNNING", leaseUntil } });
  if (runningClaim.count > 0) return { claimed: true, run: await db.evaluationRun.findUniqueOrThrow({ where: { id: runId } }) };
  return { claimed: false, run: await db.evaluationRun.findUniqueOrThrow({ where: { id: runId } }) };
}

function chunkSizeFor(mode: EvaluationMode, requested?: number) {
  const fallback = mode === "GEMINI" ? GEMINI_CHUNK_SIZE : DEGRADED_CHUNK_SIZE;
  const maximum = mode === "GEMINI" ? 3 : 25;
  return Math.max(1, Math.min(maximum, Math.floor(Number(requested ?? fallback)) || fallback));
}

async function persistedObservations(runId: string) {
  const results = await db.evaluationCaseResult.findMany({ where: { evaluationRunId: runId }, orderBy: { createdAt: "asc" }, select: { observationJson: true, metricContributionsJson: true } });
  return results.map((result) => {
    const stored = parseJson<Record<string, unknown>>(result.observationJson, {});
    return (Object.keys(stored).length ? stored : parseJson<Record<string, unknown>>(result.metricContributionsJson, errorObservation())) as EvaluationCaseObservation;
  });
}

export async function advanceEvaluationRun(runId: string, requestedChunkSize?: number) {
  const current = await db.evaluationRun.findUnique({ where: { id: runId } });
  if (!current || !current.merchantId) throw new Error("EVALUATION_RUN_NOT_FOUND");
  if (["COMPLETED", "FAILED"].includes(current.status) || (current.status === "PARTIAL" && current.processedCases >= current.totalCases)) return current;

  const claim = await claimEvaluationRun(runId);
  if (!claim.claimed) return claim.run;
  const run = claim.run;
  if (!run.merchantId) throw new Error("EVALUATION_RUN_NOT_FOUND");
  const merchantId = run.merchantId;
  const startedAt = run.startedAt ?? new Date();
  const dataset = await loadEvaluationDataset(run.datasetType as DatasetType, run.seed);
  const fixtures = dataset.fixtures.slice(0, run.totalCases);
  const existing = await db.evaluationCaseResult.findMany({ where: { evaluationRunId: run.id }, select: { fixtureId: true } });
  const existingFixtureIds = new Set(existing.map((result) => result.fixtureId));
  const nextFixtures = fixtures.filter((fixture) => !existingFixtureIds.has(fixture.fixtureId)).slice(0, chunkSizeFor(run.aiMode as EvaluationMode, requestedChunkSize));

  try {
    for (const fixture of nextFixtures) {
      try {
        await persistEvaluationResult(run.id, fixture, await evaluateFixture(run.id, merchantId, run.aiMode as EvaluationMode, fixture));
      } catch (error) {
        await persistEvaluationError(run.id, fixture, error);
      }
      const processedCases = await db.evaluationCaseResult.count({ where: { evaluationRunId: run.id } });
      await db.evaluationRun.update({ where: { id: run.id }, data: { processedCases, leaseUntil: new Date(Date.now() + RUN_LEASE_MS) } });
    }

    const resultsCount = await db.evaluationCaseResult.count({ where: { evaluationRunId: run.id } });
    const observations = await persistedObservations(run.id);
    const metrics = calculateEvaluationMetrics(observations);
    const completed = resultsCount >= fixtures.length;
    return db.evaluationRun.update({
      where: { id: run.id },
      data: {
        status: completed ? (observations.some((observation) => !observation.processedSafely) ? "PARTIAL" : "COMPLETED") : "RUNNING",
        completedAt: completed ? new Date() : null,
        durationMs: completed ? Date.now() - startedAt.getTime() : null,
        metricsJson: stringify(metrics),
        processedCases: resultsCount,
        leaseUntil: null
      }
    });
  } catch (error) {
    const observations = await persistedObservations(run.id);
    await db.evaluationRun.update({ where: { id: run.id }, data: { status: "FAILED", completedAt: new Date(), durationMs: Date.now() - startedAt.getTime(), errorMessage: errorMessage(error), metricsJson: stringify(calculateEvaluationMetrics(observations)), processedCases: observations.length, leaseUntil: null } });
    throw error;
  }
}

export async function executeEvaluationRun(runId: string) {
  let run = await db.evaluationRun.findUnique({ where: { id: runId } });
  if (!run || !run.merchantId) throw new Error("EVALUATION_RUN_NOT_FOUND");
  while (!["COMPLETED", "FAILED"].includes(run.status) && !(run.status === "PARTIAL" && run.processedCases >= run.totalCases)) {
    const previousProcessed = run.processedCases;
    run = await advanceEvaluationRun(runId);
    if (run.status === "RUNNING" && run.processedCases === previousProcessed) break;
  }
  return run;
}

export function evaluationSchemaVersion() {
  return EVALUATION_SCHEMA_VERSION;
}
