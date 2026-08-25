import { describe, expect, it } from "vitest";

import { assessContext, lifecycleOutcome } from "@/lib/normalization/context";
import { normalizeFailure } from "@/lib/normalization/normalize-failure";
import { assertAllowedTransition } from "@/lib/lifecycle/state-machine";

const completeFailedPayment = {
  externalEventId: "unseen-event-001",
  merchantId: "merchant-unseen",
  caseType: "FAILED_PAYMENT",
  amountPaise: 149900,
  paymentStatus: "FAILED",
  paymentMethod: "UPI",
  failureReasonRaw: "Bank timeout while processing UPI collect",
  previousAttempts: 1,
  successfulPaymentCount: 4,
  remindersSent: 0,
  disputeActive: false,
  alreadyPaid: false,
  createdAt: "2026-08-23T10:00:00.000Z"
};

describe("M2 deterministic normalization", () => {
  it("maps unseen timeout wording without using a fixture ID", () => {
    const result = normalizeFailure({ caseType: "FAILED_PAYMENT", failureReasonRaw: completeFailedPayment.failureReasonRaw });
    expect(result.category).toBe("TEMPORARY_NETWORK_FAILURE");
    expect(result.source).toBe("ALIAS_PATTERN");
  });

  it("passes a supported canonical category through unchanged", () => {
    const result = normalizeFailure({ caseType: "FAILED_PAYMENT", failureCategory: "ISSUER_DECLINE", failureReasonRaw: "unfamiliar wording" });
    expect(result.category).toBe("ISSUER_DECLINE");
    expect(result.source).toBe("CANONICAL");
    expect(result.confidence).toBe(1);
  });

  it("routes unfamiliar wording to UNKNOWN_FAILURE", () => {
    const result = normalizeFailure({ caseType: "FAILED_PAYMENT", failureReasonRaw: "The payment entered an unsupported moonlight protocol" });
    expect(result.category).toBe("UNKNOWN_FAILURE");
    expect(result.confidence).toBe(0);
  });

  it("uses supported case type context when no failure reason exists", () => {
    expect(normalizeFailure({ caseType: "OVERDUE_INVOICE" }).category).toBe("OVERDUE_RECEIVABLE");
    expect(normalizeFailure({ caseType: "CHECKOUT_ABANDONMENT" }).category).toBe("CHECKOUT_ABANDONED");
  });
});

describe("M2 context and contradiction rules", () => {
  it("marks absent optional context as partially complete without crashing", () => {
    const category = normalizeFailure(completeFailedPayment).category;
    const assessment = assessContext({ ...completeFailedPayment, successfulPaymentCount: undefined }, category);
    expect(assessment.state).toBe("PARTIALLY_COMPLETE");
    expect(assessment.missingFields).toContain("successfulPaymentCount");
    expect(lifecycleOutcome(assessment, category)).toBe("HUMAN_REVIEW");
  });

  it("requires invoice due context for overdue invoices", () => {
    const category = normalizeFailure({ caseType: "OVERDUE_INVOICE" }).category;
    const assessment = assessContext({ ...completeFailedPayment, caseType: "OVERDUE_INVOICE", invoice: undefined }, category);
    expect(assessment.state).toBe("INSUFFICIENT_INFORMATION");
    expect(assessment.missingFields).toContain("invoice due context");
  });

  it("detects already-paid and successful-payment contradictions", () => {
    const category = normalizeFailure({ ...completeFailedPayment, alreadyPaid: true }).category;
    const alreadyPaid = assessContext({ ...completeFailedPayment, alreadyPaid: true }, category);
    expect(alreadyPaid.state).toBe("CONTRADICTORY");
    expect(alreadyPaid.contradictionFlags).toContain("ALREADY_PAID_WITH_UNSETTLED_STATUS");

    const paid = assessContext({ ...completeFailedPayment, paymentStatus: "PAID" }, category);
    expect(paid.state).toBe("CONTRADICTORY");
    expect(paid.contradictionFlags).toContain("PAID_STATUS_ON_RECOVERY_CASE");
  });

  it("does not crash on an unsupported future case type", () => {
    const category = normalizeFailure({ caseType: "REFUND_REQUEST", failureReasonRaw: "not in M2" }).category;
    const assessment = assessContext({ ...completeFailedPayment, caseType: "REFUND_REQUEST" }, category);
    expect(category).toBe("UNSUPPORTED_CASE");
    expect(assessment.safetyFlags).toContain("UNSUPPORTED_CASE");
    expect(lifecycleOutcome(assessment, category)).toBe("HUMAN_REVIEW");
  });
});

describe("M2 lifecycle transition rules", () => {
  it("allows the M2 happy path", () => {
    expect(() => assertAllowedTransition("RECEIVED", "VALIDATING")).not.toThrow();
    expect(() => assertAllowedTransition("VALIDATING", "NORMALIZING")).not.toThrow();
    expect(() => assertAllowedTransition("NORMALIZING", "READY_FOR_ANALYSIS")).not.toThrow();
  });

  it("rejects skipping directly from received to analysis", () => {
    expect(() => assertAllowedTransition("RECEIVED", "READY_FOR_ANALYSIS")).toThrow("INVALID_STATE_TRANSITION");
  });
});
