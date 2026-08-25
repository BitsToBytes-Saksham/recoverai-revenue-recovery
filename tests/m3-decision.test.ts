import { describe, expect, it } from "vitest";

import { decideRecoveryCase, type DecisionContext } from "@/lib/agent/decision-engine";
import { resolveFailureCategory } from "@/lib/normalization/resolve-failure-category";
import { agentDecisionSchema } from "@/lib/schemas/agent-decision";

const readyContext: DecisionContext = {
  caseType: "FAILED_PAYMENT",
  amountPaise: 149900,
  paymentStatus: "FAILED",
  failureCategory: "TEMPORARY_NETWORK_FAILURE",
  normalizationConfidence: 0.92,
  contextState: "READY_FOR_ANALYSIS",
  contextIssues: [],
  contradictionFlags: [],
  safetyFlags: [],
  previousAttempts: 1,
  successfulPaymentCount: 4,
  remindersSent: 0,
  checkoutVisits: null
};

describe("M3 semantic normalization boundary", () => {
  it("accepts an existing taxonomy category from the semantic path", async () => {
    const result = await resolveFailureCategory(
      { caseType: "FAILED_PAYMENT", failureReasonRaw: "issuer connectivity problem while authorizing request" },
      async () => ({
        status: "ACCEPTED",
        result: { category: "ISSUER_DECLINE", confidence: 0.82, evidence: ["issuer connectivity", "authorization request"] },
        evidence: ["issuer connectivity", "authorization request"],
        model: "test-model"
      })
    );

    expect(result.category).toBe("ISSUER_DECLINE");
    expect(result.source).toBe("AI_SEMANTIC");
    expect(result.confidence).toBe(0.82);
  });

  it("keeps ambiguous semantic output as UNKNOWN_FAILURE", async () => {
    const result = await resolveFailureCategory(
      { caseType: "FAILED_PAYMENT", failureReasonRaw: "something happened during payment" },
      async () => ({ status: "UNKNOWN_FAILURE", evidence: ["confidence below threshold"], model: "test-model" })
    );

    expect(result.category).toBe("UNKNOWN_FAILURE");
    expect(result.source).toBe("UNKNOWN");
    expect(result.confidence).toBe(0);
  });

  it("rejects malformed semantic output before it becomes canonical data", async () => {
    const result = await resolveFailureCategory(
      { caseType: "FAILED_PAYMENT", failureReasonRaw: "ambiguous provider message" },
      async () => ({
        status: "ACCEPTED",
        result: { category: "INVENTED_CATEGORY", confidence: 0.99, evidence: ["unsupported"] } as never,
        evidence: ["local schema rejection"],
        model: "test-model"
      })
    );

    expect(result.category).toBe("UNKNOWN_FAILURE");
    expect(result.source).toBe("UNKNOWN");
  });
});

describe("M3 decision engine", () => {
  it("uses deterministic degraded mode when the provider is unavailable", async () => {
    const result = await decideRecoveryCase(readyContext, async () => ({
      status: "UNAVAILABLE",
      issues: ["provider unavailable"],
      model: "gpt-test"
    }));

    expect(result.mode).toBe("DEGRADED");
    expect(result.status).toBe("FALLBACK");
    expect(result.decision.recommendedAction).toBe("CREATE_PAYMENT_LINK");
    expect(result.validationIssues).toContain("provider unavailable");
  });

  it("routes malformed model output to human review", async () => {
    const result = await decideRecoveryCase(readyContext, async () => ({
      status: "INVALID",
      issues: ["schema validation failed"],
      model: "gpt-test"
    }));

    expect(result.mode).toBe("DEGRADED");
    expect(result.decision.recommendedAction).toBe("HUMAN_REVIEW");
    expect(result.decision.requiresHumanApproval).toBe(true);
  });

  it("does not decide an action for unknown or incomplete context", async () => {
    const result = await decideRecoveryCase({ ...readyContext, failureCategory: "UNKNOWN_FAILURE", contextState: "READY_FOR_ANALYSIS" }, async () => {
      throw new Error("provider must not be called for unknown context");
    });

    expect(result.decision.recommendedAction).toBe("HUMAN_REVIEW");
    expect(result.decision.requiresHumanApproval).toBe(true);
  });

  it("accepts only the typed decision contract", () => {
    const valid = agentDecisionSchema.safeParse({
      recoverabilityScore: 0.5,
      priority: "MEDIUM",
      recommendedAction: "HUMAN_REVIEW",
      contactStrategy: "NONE",
      requiresHumanApproval: true,
      confidence: 0.4,
      reasonCodes: ["UNKNOWN_FAILURE"],
      evidenceFields: ["failureCategory"],
      missingInformation: [],
      explanation: "Review is required.",
      alternatives: []
    });
    const invalid = agentDecisionSchema.safeParse({ ...valid.data, recommendedAction: "TRANSFER_MONEY" });

    expect(valid.success).toBe(true);
    expect(invalid.success).toBe(false);
  });
});
