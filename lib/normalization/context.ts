import { CASE_TYPES, type ContextState, type FailureCategory, type LifecycleState } from "@/lib/domain/enums";
import type { NormalizationCandidate } from "@/lib/normalization/normalize-failure";

export type ContextCandidate = NormalizationCandidate & {
  externalEventId?: unknown;
  merchantId?: unknown;
  amountPaise?: unknown;
  paymentStatus?: unknown;
  createdAt?: unknown;
  paymentMethod?: unknown;
  previousAttempts?: unknown;
  successfulPaymentCount?: unknown;
  remindersSent?: unknown;
  checkoutVisits?: unknown;
  subscription?: unknown;
  invoice?: unknown;
};

export type ContextAssessment = {
  state: ContextState;
  missingFields: string[];
  issues: string[];
  contradictionFlags: string[];
  safetyFlags: string[];
};

const supportedCaseTypes = new Set<string>(CASE_TYPES);

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

function hasSubscriptionContext(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const subscription = value as Record<string, unknown>;
  return isPresent(subscription.subscriptionId) || isPresent(subscription.renewalAttempt);
}

function hasInvoiceContext(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const invoice = value as Record<string, unknown>;
  return isPresent(invoice.invoiceId) && (isPresent(invoice.dueDate) || isPresent(invoice.daysOverdue));
}

export function assessContext(input: ContextCandidate, category: FailureCategory): ContextAssessment {
  const missingFields: string[] = [];
  const issues: string[] = [];
  const contradictionFlags: string[] = [];
  const safetyFlags: string[] = [];

  for (const field of ["externalEventId", "merchantId", "caseType", "amountPaise", "paymentStatus", "createdAt"] as const) {
    if (!isPresent(input[field])) missingFields.push(field);
  }

  if (typeof input.caseType === "string" && !supportedCaseTypes.has(input.caseType)) {
    safetyFlags.push("UNSUPPORTED_CASE");
    issues.push("caseType is outside the supported M2 workflows");
  }

  if (input.alreadyPaid === true) {
    safetyFlags.push("ALREADY_PAID");
    if (input.paymentStatus && input.paymentStatus !== "PAID") {
      contradictionFlags.push("ALREADY_PAID_WITH_UNSETTLED_STATUS");
      issues.push("alreadyPaid is true while paymentStatus is not PAID");
    }
  }

  if (input.disputeActive === true) {
    safetyFlags.push("DISPUTE_ACTIVE");
  }

  if (input.paymentStatus === "PAID" && supportedCaseTypes.has(input.caseType ?? "")) {
    contradictionFlags.push("PAID_STATUS_ON_RECOVERY_CASE");
    issues.push("paymentStatus is PAID while the case type represents unresolved recovery");
  }

  if (input.caseType === "FAILED_PAYMENT" && !isPresent(input.failureReasonRaw) && !isPresent(input.failureCategory)) {
    missingFields.push("failureReasonRaw or failureCategory");
  }

  if (input.caseType === "CHECKOUT_ABANDONMENT" && !isPresent(input.checkoutVisits)) {
    missingFields.push("checkoutVisits");
  }

  if (input.caseType === "SUBSCRIPTION_RENEWAL" && !hasSubscriptionContext(input.subscription)) {
    missingFields.push("subscription context");
  }

  if (input.caseType === "OVERDUE_INVOICE" && !hasInvoiceContext(input.invoice)) {
    missingFields.push("invoice due context");
  }

  const malformed = missingFields.some((field) => ["externalEventId", "merchantId", "caseType", "amountPaise", "paymentStatus", "createdAt"].includes(field));
  if (malformed) {
    return { state: "MALFORMED", missingFields, issues: ["One or more structural fields are missing", ...issues], contradictionFlags, safetyFlags };
  }

  if (contradictionFlags.length > 0) {
    return { state: "CONTRADICTORY", missingFields, issues, contradictionFlags, safetyFlags };
  }

  if (missingFields.length > 0) {
    return { state: "INSUFFICIENT_INFORMATION", missingFields, issues: ["Scenario-critical context is missing", ...issues], contradictionFlags, safetyFlags };
  }

  const optionalMissing = ["paymentMethod", "previousAttempts", "successfulPaymentCount", "remindersSent"].filter((field) => !isPresent(input[field as keyof ContextCandidate]));
  if (optionalMissing.length > 0) {
    return { state: "PARTIALLY_COMPLETE", missingFields: optionalMissing, issues: ["Optional context is missing", ...issues], contradictionFlags, safetyFlags };
  }

  return { state: "READY_FOR_ANALYSIS", missingFields: [], issues, contradictionFlags, safetyFlags };
}

export function lifecycleOutcome(assessment: ContextAssessment, category: FailureCategory): LifecycleState {
  if (assessment.state === "MALFORMED") return "EXCEPTION";
  if (assessment.state !== "READY_FOR_ANALYSIS") return "HUMAN_REVIEW";
  if (["UNKNOWN_FAILURE", "UNSUPPORTED_CASE", "ALREADY_PAID", "DISPUTE"].includes(category)) return "HUMAN_REVIEW";
  if (assessment.contradictionFlags.length > 0 || assessment.safetyFlags.length > 0) return "HUMAN_REVIEW";
  return "READY_FOR_ANALYSIS";
}
