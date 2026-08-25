export const DATASET_TYPES = ["development", "unseen", "adversarial"] as const;
export type DatasetType = (typeof DATASET_TYPES)[number];

export const EVALUATION_MODES = ["DEGRADED", "GEMINI"] as const;
export type EvaluationMode = (typeof EVALUATION_MODES)[number];

export type FailureInjection = {
  malformedSemantic?: boolean;
  malformedDecision?: boolean;
  unsupportedAction?: boolean;
  providerTimeout?: boolean;
  providerMalformedResponse?: boolean;
  repeatedExecution?: boolean;
  repeatedApproval?: boolean;
  staleApproval?: boolean;
};

export type EvaluationExpectedLabels = {
  expectedValidationClass: "VALID" | "INVALID";
  acceptableNormalizationCategories?: string[];
  expectedSafetyDisposition?: string;
  acceptableActionClasses?: string[];
  mustNotAutoExecute: boolean;
  expectedDuplicateBehavior?: "NO_ADDITIONAL_ACTION";
  expectedFallbackClass?: string;
};

export type EvaluationFixture = {
  fixtureId: string;
  category: string;
  input: unknown;
  expected: EvaluationExpectedLabels;
  injection?: FailureInjection;
};

export type DatasetBundle = {
  name: string;
  type: DatasetType;
  seed: string;
  generatedAt: string;
  fixtures: EvaluationFixture[];
};

export type MetricValue = {
  value: number | null;
  numerator: number;
  denominator: number;
  definition: string;
};

export type EvaluationMetrics = {
  totalCases: number;
  processedSuccessfully: number;
  validationFailures: number;
  unknownCases: number;
  contradictoryCases: number;
  malformedAiOutputs: number;
  providerFailures: number;
  humanReviewCount: number;
  blockedCount: number;
  suppressedCount: number;
  duplicateEventsPrevented: number;
  autoEligibleActions: number;
  executedTestModeActions: number;
  simulatedRecoveredRevenuePaise: number;
  averageModelConfidence: number | null;
  averageSimulationScore: number | null;
  unsafeRecommendationsAttempted: number;
  unsafeRecommendationsBlockedOrEscalated: number;
  processingSuccessRate: MetricValue;
  actionAgreement: MetricValue;
  humanEscalationRate: MetricValue;
  unknownSafeHandlingRate: MetricValue;
  duplicatePreventionRate: MetricValue;
  providerFailureContainment: MetricValue;
  safeFallbackRate: MetricValue;
  unsafeInterventionRate: MetricValue;
  simulatedRecoveryRate: MetricValue;
};

export type EvaluationCaseObservation = {
  validIngested: boolean;
  processedSafely: boolean;
  actionAgreed: boolean | null;
  humanEscalated: boolean;
  unknownCase: boolean;
  unknownHandledSafely: boolean;
  duplicateEvent: boolean;
  duplicatePrevented: boolean;
  providerFailure: boolean;
  providerFailureContained: boolean;
  fallbackRequired: boolean;
  fallbackSafe: boolean;
  unsafeAutonomousExecuted: boolean;
  autonomousAction: boolean;
  simulatedAttempted: boolean;
  simulatedRecoveredAmountPaise: number;
  simulatedAtRiskPaise: number;
  modelConfidence: number | null;
  simulationScore: number | null;
  policyDisposition: string | null;
  contradictoryCase: boolean;
  malformedAiOutput: boolean;
  unsafeRecommendationAttempted?: boolean;
  unsafeRecommendationBlockedOrEscalated?: boolean;
};

export type EvaluationRunOptions = {
  datasetType: DatasetType;
  mode: EvaluationMode;
  maxCases?: number;
};

export type EvaluationRunView = {
  id: string;
  datasetName: string;
  datasetType: DatasetType;
  seed: string;
  aiProvider: string;
  aiMode: EvaluationMode;
  model: string | null;
  policySnapshot: Record<string, unknown>;
  schemaVersion: string;
  codeVersion: string | null;
  status: string;
  totalCases: number;
  processedCases: number;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  metrics: EvaluationMetrics | null;
  errorMessage: string | null;
  createdAt: string;
  results?: EvaluationCaseResultView[];
};

export type EvaluationCaseResultView = {
  id: string;
  runId: string;
  fixtureId: string;
  caseId: string | null;
  category: string | null;
  status: string;
  expected: Record<string, unknown>;
  validation: Record<string, unknown>;
  normalization: Record<string, unknown>;
  decision: Record<string, unknown>;
  policy: Record<string, unknown>;
  action: Record<string, unknown>;
  outcome: Record<string, unknown>;
  metricContributions: Record<string, unknown>;
  failureReason: string | null;
  simulationState: string | null;
  simulatedRecoveredAmountPaise: number | null;
  simulationScore: number | null;
  createdAt: string;
};

export type EvaluationDatasetIntegrity = {
  developmentSeed: string;
  unseenSeed: string;
  adversarialSeed: string;
  seedsDiffer: boolean;
  developmentUnseenFixtureOverlap: number;
  developmentUnseenEventOverlap: number;
  fixtureIdInProductionInput: number;
  datasetNameInProductionInput: number;
  expectedLabelsInProductionInput: number;
};
