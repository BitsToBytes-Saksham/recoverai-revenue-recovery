export type ConsoleDecision = {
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
  reasonCodes: string[];
  evidenceFields: string[];
  missingInformation: string[];
  explanation: string;
  alternatives: Array<{ action: string; rejectedBecause: string[] }>;
  validationIssues: string[];
  createdAt: string;
};

export type ConsolePolicyRule = {
  id: string;
  result: string;
  observedValue: unknown;
  explanation: string;
  createdAt: string;
};

export type ConsoleAction = {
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
  executionStartedAt: string | null;
  executedAt: string | null;
  failedAt: string | null;
  reconciliationRequiredAt: string | null;
  source: string;
  operatorReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ConsoleApproval = {
  id: string;
  caseId: string;
  externalEventId: string;
  amountPaise: number;
  requestedActionType: string;
  modifiedActionType: string | null;
  actionId: string;
  actionStatus: string;
  decisionConfidence: number;
  policyOutcome: string;
  policyRuleIds: string[];
  reason: string;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  status: string;
};

export type ConsoleCase = {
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
  normalizationEvidence: string[];
  inputState: string;
  contextState: string | null;
  contextIssues: string[];
  contradictionFlags: string[];
  safetyFlags: string[];
  lifecycleStatus: string;
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  checkoutVisits: number | null;
  alreadyPaid: boolean;
  disputeActive: boolean;
  createdAt: string;
  normalizedAt: string | null;
  decision: ConsoleDecision | null;
  policyOutcome: string | null;
  policyRules: ConsolePolicyRule[];
  action: ConsoleAction | null;
  approval: ConsoleApproval | null;
};

export type ConsoleActivity = {
  id: string;
  eventType: string;
  message: string | null;
  caseId: string | null;
  caseLabel: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type ConsoleMerchant = {
  id: string;
  name: string;
  autoActionThresholdPaise: number;
  contactLimit: number;
  highConfidenceThreshold: number;
  mediumConfidenceThreshold: number;
};

export type ConsoleOverview = {
  revenueAtRiskPaise: number;
  totalActiveCases: number;
  readyForAnalysis: number;
  awaitingApproval: number;
  blockedSuppressed: number;
  executedTestActions: number;
  exceptions: number;
  funnel: Array<{ label: string; value: number }>;
};

export type SimulationStrategy = {
  action: string;
  score: number;
  contactPressure: "None" | "Low" | "Medium";
  delay: string;
  rationale: string;
};

export type RecoverySimulation = {
  seed: string;
  selectedAction: string;
  outcome: "SIMULATED_RECOVERED" | "SIMULATED_UNRESOLVED";
  recoveredAmountPaise: number;
  strategies: SimulationStrategy[];
  notes: string[];
};

export type CounterfactualExplanation = {
  selected: string;
  whySelected: string;
  alternatives: Array<{ action: string; explanation: string }>;
};

export type ConsoleSnapshot = {
  merchant: ConsoleMerchant;
  overview: ConsoleOverview;
  cases: ConsoleCase[];
  approvals: ConsoleApproval[];
  recentActivity: ConsoleActivity[];
};

export type ConsoleCaseDetail = {
  case: ConsoleCase;
  auditTimeline: ConsoleActivity[];
  simulation: RecoverySimulation;
  counterfactual: CounterfactualExplanation;
};
