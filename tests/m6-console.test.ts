import { describe, expect, it } from "vitest";

import { buildOverview } from "@/lib/console/queries";
import type { ConsoleCase } from "@/lib/console/types";
import type { SimulationInput } from "@/lib/simulation/recovery-simulation";
import { buildCounterfactualExplanation, runRecoverySimulation } from "@/lib/simulation/recovery-simulation";

const input: SimulationInput = {
  caseFingerprint: "case-simulation-001",
  amountPaise: 149900,
  caseType: "FAILED_PAYMENT",
  failureCategory: "TEMPORARY_NETWORK_FAILURE",
  contextState: "READY_FOR_ANALYSIS",
  previousAttempts: 1,
  successfulPaymentCount: 4,
  remindersSent: 0,
  checkoutVisits: null,
  alreadyPaid: false,
  disputeActive: false,
  contradictionFlags: [],
  safetyFlags: [],
  selectedAction: "DEFER_RETRY",
  policyOutcome: "ALLOW_AUTO",
  decisionReasonCodes: ["TEMPORARY_NETWORK_FAILURE"],
  decisionEvidenceFields: ["failureCategory", "successfulPaymentCount"]
};

function caseFixture(overrides: Partial<ConsoleCase>): ConsoleCase {
  return {
    id: "case-fixture",
    merchantId: "merchant-fixture",
    externalEventId: "fixture-event",
    caseType: "FAILED_PAYMENT",
    amountPaise: 10000,
    currency: "INR",
    paymentStatus: "FAILED",
    paymentMethod: "UPI",
    failureReasonRaw: "timeout",
    failureCategory: "TEMPORARY_NETWORK_FAILURE",
    normalizationSource: "ALIAS_PATTERN",
    normalizationConfidence: 0.9,
    normalizationEvidence: ["timeout"],
    inputState: "VALID",
    contextState: "READY_FOR_ANALYSIS",
    contextIssues: [],
    contradictionFlags: [],
    safetyFlags: [],
    lifecycleStatus: "READY_FOR_ANALYSIS",
    previousAttempts: 1,
    successfulPaymentCount: 2,
    remindersSent: 0,
    checkoutVisits: null,
    alreadyPaid: false,
    disputeActive: false,
    createdAt: "2026-08-24T00:00:00.000Z",
    normalizedAt: "2026-08-24T00:00:01.000Z",
    decision: null,
    policyOutcome: null,
    policyRules: [],
    action: null,
    approval: null,
    ...overrides
  };
}

describe("M6 deterministic simulation", () => {
  it("builds dashboard aggregates from case and action state", () => {
    const overview = buildOverview([
      caseFixture({ amountPaise: 15000 }),
      caseFixture({ id: "executed", amountPaise: 25000, action: { id: "action", actionType: "CREATE_PAYMENT_LINK", actionVersion: "m5", policyOutcome: "ALLOW_AUTO", status: "EXECUTED", provider: "RAZORPAY", providerReference: "RR-action", providerPaymentLinkId: "plink_test", providerShortUrl: "https://rzp.io/test", providerStatus: "created", lastProviderErrorCode: null, lastProviderErrorMessage: null, executionAttemptCount: 1, executionStartedAt: "2026-08-24T00:00:02.000Z", executedAt: "2026-08-24T00:00:03.000Z", failedAt: null, reconciliationRequiredAt: null, source: "AI_RECOMMENDATION", operatorReason: null, createdAt: "2026-08-24T00:00:02.000Z", updatedAt: "2026-08-24T00:00:03.000Z" } })
    ]);
    expect(overview.revenueAtRiskPaise).toBe(15000);
    expect(overview.executedTestActions).toBe(1);
    expect(overview.funnel.find((step) => step.label === "Actioned")?.value).toBe(1);
  });

  it("repeats exactly for the same seed and context", () => {
    expect(runRecoverySimulation(input, "seed-a")).toEqual(runRecoverySimulation(input, "seed-a"));
    expect(runRecoverySimulation(input, "seed-a").seed).toBe("seed-a");
  });

  it("keeps heuristic scores in the documented range", () => {
    const result = runRecoverySimulation(input, "range-seed");
    expect(result.strategies).toHaveLength(4);
    expect(result.strategies.every((strategy) => strategy.score >= 0 && strategy.score <= 100)).toBe(true);
    expect(["SIMULATED_RECOVERED", "SIMULATED_UNRESOLVED"]).toContain(result.outcome);
  });

  it("builds counterfactuals from supported alternatives and structured evidence", () => {
    const simulation = runRecoverySimulation(input, "counterfactual-seed");
    const explanation = buildCounterfactualExplanation(input, simulation);
    expect(explanation.selected).toBe("DEFER RETRY");
    expect(explanation.whySelected).toContain("TEMPORARY_NETWORK_FAILURE");
    expect(explanation.alternatives.every((item) => item.action !== "TRANSFER_MONEY")).toBe(true);
  });

  it("routes unsafe context to a simulated unresolved result", () => {
    const result = runRecoverySimulation({ ...input, disputeActive: true }, "unsafe-seed");
    expect(result.outcome).toBe("SIMULATED_UNRESOLVED");
    expect(result.recoveredAmountPaise).toBe(0);
  });
});
