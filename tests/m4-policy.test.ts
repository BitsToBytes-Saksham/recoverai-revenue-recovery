import { describe, expect, it } from "vitest";

import { evaluatePolicy, type PolicyInput } from "@/lib/policy/engine";

const base: PolicyInput = {
  lifecycleStatus: "READY_FOR_ANALYSIS",
  contextState: "READY_FOR_ANALYSIS",
  amountPaise: 149900,
  alreadyPaid: false,
  disputeActive: false,
  remindersSent: 0,
  normalizationConfidence: 0.95,
  decisionStatus: "VALID",
  decisionConfidence: 0.95,
  recommendedAction: "CREATE_PAYMENT_LINK",
  contactStrategy: "REMIND_ONCE",
  requiresHumanApproval: false,
  autoActionThresholdPaise: 500000,
  contactLimit: 3,
  highConfidenceThreshold: 0.8,
  mediumConfidenceThreshold: 0.55
};

describe("M4 deterministic policy engine", () => {
  it("allows a complete low-value high-confidence recommendation", () => {
    const result = evaluatePolicy(base);
    expect(result.outcome).toBe("ALLOW_AUTO");
    expect(result.triggeredRuleIds).toEqual([]);
  });

  it("requires approval above the merchant threshold", () => {
    const result = evaluatePolicy({ ...base, amountPaise: 500001 });
    expect(result.outcome).toBe("REQUIRE_APPROVAL");
    expect(result.triggeredRuleIds).toContain("GR-04");
  });

  it("blocks already-paid and disputed cases", () => {
    expect(evaluatePolicy({ ...base, alreadyPaid: true }).outcome).toBe("BLOCK");
    expect(evaluatePolicy({ ...base, disputeActive: true }).outcome).toBe("BLOCK");
  });

  it("suppresses contact after the merchant limit", () => {
    const result = evaluatePolicy({ ...base, remindersSent: 3 });
    expect(result.outcome).toBe("SUPPRESS");
    expect(result.triggeredRuleIds).toContain("GR-03");
  });

  it("requires approval for low confidence or model-requested review", () => {
    expect(evaluatePolicy({ ...base, decisionConfidence: 0.79 }).outcome).toBe("REQUIRE_APPROVAL");
    expect(evaluatePolicy({ ...base, requiresHumanApproval: true }).outcome).toBe("REQUIRE_APPROVAL");
    expect(evaluatePolicy({ ...base, recommendedAction: "HUMAN_REVIEW" }).outcome).toBe("REQUIRE_APPROVAL");
  });

  it("routes unsafe context and invalid model status to exception", () => {
    expect(evaluatePolicy({ ...base, contextState: "CONTRADICTORY" }).outcome).toBe("EXCEPTION");
    expect(evaluatePolicy({ ...base, decisionStatus: "INVALID" }).outcome).toBe("EXCEPTION");
  });

  it("blocks unsupported actions, terminal cases, and existing actions", () => {
    expect(evaluatePolicy({ ...base, recommendedAction: "TRANSFER_MONEY" }).outcome).toBe("BLOCK");
    expect(evaluatePolicy({ ...base, lifecycleStatus: "EXCEPTION" }).outcome).toBe("BLOCK");
    expect(evaluatePolicy({ ...base, actionAlreadyExists: true }).outcome).toBe("BLOCK");
  });
});
