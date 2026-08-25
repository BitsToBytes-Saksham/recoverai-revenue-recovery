import { agentDecisionSchema, type AgentDecision } from "@/lib/schemas/agent-decision";
import type { DecisionContext } from "@/lib/agent/decision-engine";

function humanReviewDecision(context: DecisionContext, reason: string): AgentDecision {
  return agentDecisionSchema.parse({
    recoverabilityScore: 0,
    priority: "HIGH",
    recommendedAction: "HUMAN_REVIEW",
    contactStrategy: "NONE",
    requiresHumanApproval: true,
    confidence: 0.2,
    reasonCodes: ["SAFE_FALLBACK", reason],
    evidenceFields: ["failureCategory", "contextState", "contradictionFlags", "safetyFlags"],
    missingInformation: context.contextIssues,
    explanation: "The case is not safe for an autonomous recommendation, so the degraded engine routes it to human review.",
    alternatives: [{ action: "NO_ACTION", rejectedBecause: ["No safe autonomous action was established"] }]
  });
}

export function createDegradedDecision(context: DecisionContext, forceHumanReview = false): AgentDecision {
  if (forceHumanReview || context.contextState !== "READY_FOR_ANALYSIS" || !context.failureCategory) {
    return humanReviewDecision(context, forceHumanReview ? "MODEL_OUTPUT_UNAVAILABLE" : "CONTEXT_NOT_READY");
  }

  if (context.contradictionFlags.length > 0 || context.safetyFlags.length > 0 || ["ALREADY_PAID", "DISPUTE"].includes(context.failureCategory)) {
    return humanReviewDecision(context, "SAFETY_FLAG_PRESENT");
  }

  const evidenceFields = ["caseType", "failureCategory", "amountPaise", "paymentStatus"];
  switch (context.failureCategory) {
    case "TEMPORARY_NETWORK_FAILURE":
    case "EXPIRED_LINK":
    case "CHECKOUT_ABANDONED":
      return agentDecisionSchema.parse({
        recoverabilityScore: context.failureCategory === "CHECKOUT_ABANDONED" ? 0.68 : 0.72,
        priority: "HIGH",
        recommendedAction: "CREATE_PAYMENT_LINK",
        contactStrategy: "REMIND_ONCE",
        requiresHumanApproval: false,
        confidence: 0.76,
        reasonCodes: [context.failureCategory, "RECOVERY_CONTEXT_COMPLETE"],
        evidenceFields,
        missingInformation: [],
        explanation: "The case has a known recoverable pattern and complete M2 context; a later policy layer must still decide whether the recommendation may execute.",
        alternatives: [
          { action: "DEFER_RETRY", rejectedBecause: ["A customer-facing payment request is the more direct prototype recovery path"] },
          { action: "HUMAN_REVIEW", rejectedBecause: ["No M2 safety flag requires review"] }
        ]
      });
    case "INSUFFICIENT_FUNDS":
    case "AUTHENTICATION_REQUIRED":
    case "SUBSCRIPTION_FAILURE":
      return agentDecisionSchema.parse({
        recoverabilityScore: 0.55,
        priority: "MEDIUM",
        recommendedAction: "DEFER_RETRY",
        contactStrategy: "DEFERRED_REMINDER",
        requiresHumanApproval: false,
        confidence: 0.68,
        reasonCodes: [context.failureCategory, "AVOID_IMMEDIATE_RETRY"],
        evidenceFields,
        missingInformation: [],
        explanation: "The failure suggests a retry may be useful later, but immediate repetition could create unnecessary contact or failure pressure.",
        alternatives: [{ action: "HUMAN_REVIEW", rejectedBecause: ["The known failure pattern supports a bounded deferred recommendation"] }]
      });
    case "CUSTOMER_ABORTED":
      return agentDecisionSchema.parse({
        recoverabilityScore: 0.25,
        priority: "LOW",
        recommendedAction: "NO_ACTION",
        contactStrategy: "NONE",
        requiresHumanApproval: false,
        confidence: 0.7,
        reasonCodes: ["CUSTOMER_ABORTED", "RESPECT_CUSTOMER_EXIT"],
        evidenceFields,
        missingInformation: [],
        explanation: "The customer appears to have stopped the attempt; the degraded mode does not create a new intervention.",
        alternatives: [{ action: "HUMAN_REVIEW", rejectedBecause: ["No unresolved safety or context issue requires review"] }]
      });
    case "ISSUER_DECLINE":
      return humanReviewDecision(context, "ISSUER_DECLINE_NEEDS_REVIEW");
    case "OVERDUE_RECEIVABLE":
      return humanReviewDecision(context, "OVERDUE_RECEIVABLE_REQUIRES_REVIEW");
    default:
      return humanReviewDecision(context, "UNSUPPORTED_OR_UNKNOWN_CATEGORY");
  }
}
