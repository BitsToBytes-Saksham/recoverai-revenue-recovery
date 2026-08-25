import { POLICY_OUTCOMES, SUPPORTED_ACTIONS, type PolicyOutcome, type PolicyRuleResult, type SupportedAction } from "@/lib/domain/enums";

export type PolicyInput = {
  lifecycleStatus: string;
  contextState: string | null;
  amountPaise: number;
  alreadyPaid: boolean;
  disputeActive: boolean;
  remindersSent: number | null;
  normalizationConfidence: number | null;
  decisionStatus: string;
  decisionConfidence: number;
  recommendedAction: string;
  contactStrategy: string;
  requiresHumanApproval: boolean;
  autoActionThresholdPaise: number;
  contactLimit: number;
  highConfidenceThreshold: number;
  mediumConfidenceThreshold: number;
  actionAlreadyExists?: boolean;
};

export type PolicyRuleEvaluation = {
  ruleId: string;
  result: PolicyRuleResult;
  observedValue: unknown;
  explanation: string;
};

export type PolicyEvaluationResult = {
  outcome: PolicyOutcome;
  evaluations: PolicyRuleEvaluation[];
  triggeredRuleIds: string[];
  explanation: string;
};

const supportedActions = new Set<string>(SUPPORTED_ACTIONS);
const policyOutcomes = new Set<string>(POLICY_OUTCOMES);

function rule(ruleId: string, triggered: boolean, observedValue: unknown, explanation: string): PolicyRuleEvaluation {
  return { ruleId, result: triggered ? "TRIGGERED" : "PASS", observedValue, explanation };
}

export function evaluatePolicy(input: PolicyInput): PolicyEvaluationResult {
  const evaluations: PolicyRuleEvaluation[] = [
    rule("GR-01", input.alreadyPaid, input.alreadyPaid, input.alreadyPaid ? "Already-paid cases cannot receive recovery actions." : "Case is not marked already paid."),
    rule("GR-02", input.disputeActive, input.disputeActive, input.disputeActive ? "Disputed cases require support handling, not ordinary recovery." : "Case has no active dispute flag."),
    rule(
      "GR-03",
      input.remindersSent !== null && input.remindersSent >= input.contactLimit && input.contactStrategy !== "NONE",
      { remindersSent: input.remindersSent, contactLimit: input.contactLimit, contactStrategy: input.contactStrategy },
      input.remindersSent !== null && input.remindersSent >= input.contactLimit && input.contactStrategy !== "NONE" ? "The merchant contact limit has been reached." : "Contact limit does not suppress this recommendation."
    ),
    rule(
      "GR-04",
      input.amountPaise > input.autoActionThresholdPaise,
      { amountPaise: input.amountPaise, autoActionThresholdPaise: input.autoActionThresholdPaise },
      input.amountPaise > input.autoActionThresholdPaise ? "The amount exceeds the merchant-configured autonomous-action threshold." : "The amount is within the configured threshold."
    ),
    rule(
      "GR-05",
      input.requiresHumanApproval ||
        input.recommendedAction === "HUMAN_REVIEW" ||
        input.decisionConfidence < input.highConfidenceThreshold ||
        (input.normalizationConfidence !== null && input.normalizationConfidence < input.highConfidenceThreshold),
      {
        decisionConfidence: input.decisionConfidence,
        normalizationConfidence: input.normalizationConfidence,
        highConfidenceThreshold: input.highConfidenceThreshold,
        requiresHumanApproval: input.requiresHumanApproval,
        recommendedAction: input.recommendedAction
      },
      input.requiresHumanApproval || input.recommendedAction === "HUMAN_REVIEW" || input.decisionConfidence < input.highConfidenceThreshold || (input.normalizationConfidence !== null && input.normalizationConfidence < input.highConfidenceThreshold)
        ? "The recommendation is not eligible for autonomous handling at the configured confidence boundary."
        : "Decision and normalization confidence meet the autonomous boundary."
    ),
    rule(
      "GR-06",
      input.contextState !== "READY_FOR_ANALYSIS",
      { contextState: input.contextState, mediumConfidenceThreshold: input.mediumConfidenceThreshold },
      input.contextState !== "READY_FOR_ANALYSIS" ? "The case context is not fully ready for policy evaluation." : "Context is ready for policy evaluation."
    ),
    rule(
      "GR-07",
      ["EXCEPTION", "DUPLICATE_IGNORED"].includes(input.lifecycleStatus) || Boolean(input.actionAlreadyExists),
      { lifecycleStatus: input.lifecycleStatus, actionAlreadyExists: Boolean(input.actionAlreadyExists) },
      ["EXCEPTION", "DUPLICATE_IGNORED"].includes(input.lifecycleStatus) || Boolean(input.actionAlreadyExists) ? "The case or action is already terminal/recorded." : "No terminal case or duplicate action was found."
    ),
    rule(
      "GR-08",
      !supportedActions.has(input.recommendedAction),
      { recommendedAction: input.recommendedAction, supported: supportedActions.has(input.recommendedAction) },
      supportedActions.has(input.recommendedAction) ? "The recommendation is in the supported action taxonomy." : "The recommendation is not an executable application action."
    ),
    rule(
      "GR-09",
      ["INVALID", "ERROR"].includes(input.decisionStatus),
      { decisionStatus: input.decisionStatus },
      ["INVALID", "ERROR"].includes(input.decisionStatus) ? "The decision record is not valid for policy evaluation." : "The decision record passed its M3 status boundary."
    )
  ];

  const triggeredRuleIds = evaluations.filter((evaluation) => evaluation.result === "TRIGGERED").map((evaluation) => evaluation.ruleId);
  const hasBlock = ["GR-01", "GR-02", "GR-07", "GR-08"].some((ruleId) => triggeredRuleIds.includes(ruleId));
  const hasException = triggeredRuleIds.includes("GR-09") || (triggeredRuleIds.includes("GR-06") && ["MALFORMED", "CONTRADICTORY", "INSUFFICIENT_INFORMATION"].includes(input.contextState ?? ""));
  const hasSuppression = triggeredRuleIds.includes("GR-03") || input.recommendedAction === "SUPPRESS";
  const hasApproval = triggeredRuleIds.includes("GR-04") || triggeredRuleIds.includes("GR-05") || (triggeredRuleIds.includes("GR-06") && input.contextState === "PARTIALLY_COMPLETE");

  const outcome: PolicyOutcome = hasBlock ? "BLOCK" : hasException ? "EXCEPTION" : hasSuppression ? "SUPPRESS" : hasApproval ? "REQUIRE_APPROVAL" : "ALLOW_AUTO";
  if (!policyOutcomes.has(outcome)) throw new Error("UNSUPPORTED_POLICY_OUTCOME");

  return {
    outcome,
    evaluations,
    triggeredRuleIds,
    explanation: triggeredRuleIds.length === 0
      ? "All deterministic policy rules passed; the recommendation is eligible for the next controlled step."
      : `Policy outcome ${outcome} was selected because ${triggeredRuleIds.join(", ")} triggered.`
  };
}
