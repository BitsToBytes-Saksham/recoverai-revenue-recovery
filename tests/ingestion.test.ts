import { describe, expect, it } from "vitest";

import { parseCsv } from "@/lib/ingestion/csv";
import { validateRecoveryInput } from "@/lib/schemas/recovery-case";

const validInput = {
  externalEventId: "evt_001",
  merchantId: "demo-merchant",
  caseType: "FAILED_PAYMENT",
  amountPaise: 149900,
  paymentStatus: "FAILED",
  paymentMethod: "UPI",
  failureReasonRaw: "UPI request timed out",
  createdAt: "2026-08-23T10:00:00.000Z"
};

describe("M1 recovery input contract", () => {
  it("accepts a valid failed payment", () => {
    const result = validateRecoveryInput(validInput);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.currency).toBe("INR");
  });

  it("rejects missing required fields with structured issues", () => {
    const result = validateRecoveryInput({ ...validInput, amountPaise: undefined, caseType: "NOT_A_CASE" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["amountPaise", "caseType"]));
    }
  });

  it("does not accept zero or negative money", () => {
    expect(validateRecoveryInput({ ...validInput, amountPaise: 0 }).success).toBe(false);
    expect(validateRecoveryInput({ ...validInput, amountPaise: -1 }).success).toBe(false);
  });

  it("preserves unsupported fields for the raw-input boundary", () => {
    const result = validateRecoveryInput({ ...validInput, recruiterField: "unseen" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.recruiterField).toBe("unseen");
  });
});

describe("M1 CSV ingestion", () => {
  it("parses typed scalar values and quoted commas", () => {
    const rows = parseCsv([
      "externalEventId,merchantId,caseType,amountPaise,paymentStatus,failureReasonRaw,createdAt",
      'evt_002,demo-merchant,FAILED_PAYMENT,79900,FAILED,"Issuer, temporary decline",2026-08-23T10:00:00.000Z'
    ].join("\n"));

    expect(rows).toEqual([{
      externalEventId: "evt_002",
      merchantId: "demo-merchant",
      caseType: "FAILED_PAYMENT",
      amountPaise: 79900,
      paymentStatus: "FAILED",
      failureReasonRaw: "Issuer, temporary decline",
      createdAt: "2026-08-23T10:00:00.000Z"
    }]);
  });

  it("rejects rows with the wrong number of cells", () => {
    expect(() => parseCsv("id,name\n1")).toThrow(/expected 2/);
  });
});
