export const CASE_TYPES = [
  "FAILED_PAYMENT",
  "CHECKOUT_ABANDONMENT",
  "SUBSCRIPTION_RENEWAL",
  "OVERDUE_INVOICE"
] as const;

export type CaseType = (typeof CASE_TYPES)[number];

export const PAYMENT_STATUSES = ["FAILED", "PENDING", "UNPAID", "PAID"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FAILURE_CATEGORIES = [
  "TEMPORARY_NETWORK_FAILURE",
  "INSUFFICIENT_FUNDS",
  "AUTHENTICATION_REQUIRED",
  "ISSUER_DECLINE",
  "CUSTOMER_ABORTED",
  "CHECKOUT_ABANDONED",
  "EXPIRED_LINK",
  "SUBSCRIPTION_FAILURE",
  "OVERDUE_RECEIVABLE",
  "DISPUTE",
  "ALREADY_PAID",
  "UNKNOWN_FAILURE",
  "UNSUPPORTED_CASE"
] as const;

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export const NORMALIZATION_SOURCES = [
  "CANONICAL",
  "ALIAS_PATTERN",
  "AI_SEMANTIC",
  "CASE_TYPE",
  "SAFETY_FLAG",
  "UNKNOWN"
] as const;

export type NormalizationSource = (typeof NORMALIZATION_SOURCES)[number];

export const CONTEXT_STATES = [
  "READY_FOR_ANALYSIS",
  "PARTIALLY_COMPLETE",
  "INSUFFICIENT_INFORMATION",
  "CONTRADICTORY",
  "MALFORMED"
] as const;

export type ContextState = (typeof CONTEXT_STATES)[number];

export const SUPPORTED_ACTIONS = [
  "CREATE_PAYMENT_LINK",
  "DEFER_RETRY",
  "SIMULATE_REMINDER",
  "HUMAN_REVIEW",
  "SUPPRESS",
  "NO_ACTION"
] as const;

export type SupportedAction = (typeof SUPPORTED_ACTIONS)[number];

// M8 exposes only the provider-backed action for human selection. The policy
// engine still remains the authority for whether that action may proceed.
export const OPERATOR_ACTIONS = ["CREATE_PAYMENT_LINK"] as const;
export type OperatorAction = (typeof OPERATOR_ACTIONS)[number];

export const CONTACT_STRATEGIES = ["NONE", "REMIND_ONCE", "DEFERRED_REMINDER"] as const;
export type ContactStrategy = (typeof CONTACT_STRATEGIES)[number];

export const DECISION_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type DecisionPriority = (typeof DECISION_PRIORITIES)[number];

export const DECISION_MODES = ["GEMINI", "OPENAI", "DEGRADED"] as const;
export type DecisionMode = (typeof DECISION_MODES)[number];

export const DECISION_STATUSES = ["VALID", "FALLBACK", "INVALID", "ERROR"] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const POLICY_OUTCOMES = ["ALLOW_AUTO", "REQUIRE_APPROVAL", "BLOCK", "SUPPRESS", "EXCEPTION"] as const;
export type PolicyOutcome = (typeof POLICY_OUTCOMES)[number];

export const POLICY_RULE_RESULTS = ["PASS", "TRIGGERED"] as const;
export type PolicyRuleResult = (typeof POLICY_RULE_RESULTS)[number];

export const RECOVERY_ACTION_STATUSES = [
  "PROPOSED",
  "ELIGIBLE",
  "REQUIRES_APPROVAL",
  "APPROVED",
  "REJECTED",
  "BLOCKED",
  "SUPPRESSED",
  "EXCEPTION",
  "DUPLICATE_IGNORED"
] as const;
export type RecoveryActionStatus = (typeof RECOVERY_ACTION_STATUSES)[number];

export const APPROVAL_STATUSES = ["PENDING", "APPROVED", "MODIFIED", "REJECTED"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const INPUT_STATES = [
  "RECEIVED",
  "VALIDATING",
  "VALID",
  "INVALID"
] as const;

export type InputState = (typeof INPUT_STATES)[number];

export const LIFECYCLE_STATES = [
  "RECEIVED",
  "VALIDATING",
  "NORMALIZING",
  "READY_FOR_ANALYSIS",
  "HUMAN_REVIEW",
  "EXCEPTION",
  "DUPLICATE_IGNORED"
] as const;

export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

// Kept for M1 callers; M2 uses the more explicit lifecycle state type.
export const LIFECYCLE_STATUSES = ["RECEIVED", "EXCEPTION"] as const;
export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number];
