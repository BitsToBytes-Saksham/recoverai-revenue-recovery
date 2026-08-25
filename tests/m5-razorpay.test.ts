import { describe, expect, it } from "vitest";

import { createRazorpayClient, RazorpayProviderError } from "@/lib/providers/razorpay";

const link = {
  id: "plink_test_001",
  short_url: "https://rzp.io/i/test001",
  status: "created",
  reference_id: "RR-action001",
  amount: 149900,
  currency: "INR",
  created_at: 1724500000
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("M5 Razorpay adapter", () => {
  it("creates a Standard Payment Link with a deterministic reference and no notification", async () => {
    process.env.RAZORPAY_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_demo";
    process.env.RAZORPAY_KEY_SECRET = "secret-not-logged";
    let requestBody = "";
    const client = createRazorpayClient(async (_input, init) => {
      requestBody = String(init?.body ?? "");
      return response(link);
    });

    const result = await client.createStandardPaymentLink({ amountPaise: 149900, referenceId: "RR-action001", caseId: "case001", actionId: "action001" });
    const body = JSON.parse(requestBody) as Record<string, unknown>;
    expect(result.id).toBe("plink_test_001");
    expect(body.reference_id).toBe("RR-action001");
    expect(body.reminder_enable).toBe(false);
    expect((body.notes as Record<string, unknown>).recovery_case_id).toBe("case001");
  });

  it("fetches Standard Payment Links by reference_id and supports the documented collection field", async () => {
    process.env.RAZORPAY_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_demo";
    process.env.RAZORPAY_KEY_SECRET = "secret-not-logged";
    const client = createRazorpayClient(async (input) => {
      expect(String(input)).toContain("reference_id=RR-action001");
      return response({ entity: "collection", count: 1, payment_links: [link] });
    });

    const result = await client.fetchStandardPaymentLinksByReference("RR-action001");
    expect(result.collectionField).toBe("payment_links");
    expect(result.links[0]?.id).toBe("plink_test_001");
  });

  it("fails closed for live-mode or missing credentials", () => {
    process.env.RAZORPAY_MODE = "live";
    process.env.RAZORPAY_KEY_ID = "rzp_live_demo";
    process.env.RAZORPAY_KEY_SECRET = "secret-not-logged";
    expect(() => createRazorpayClient()).toThrowError(RazorpayProviderError);

    process.env.RAZORPAY_MODE = "test";
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    expect(() => createRazorpayClient()).toThrowError(RazorpayProviderError);
  });

  it("classifies reference duplication and network failure as reconciliation-required", async () => {
    process.env.RAZORPAY_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_demo";
    process.env.RAZORPAY_KEY_SECRET = "secret-not-logged";
    const duplicateClient = createRazorpayClient(async () => response({ error: { description: "payment link with given reference_id already exists" } }, 400));
    await expect(duplicateClient.createStandardPaymentLink({ amountPaise: 100, referenceId: "RR-duplicate", caseId: "case", actionId: "action" })).rejects.toMatchObject({ code: "REFERENCE_REQUIRES_RECONCILIATION", ambiguous: true });

    const networkClient = createRazorpayClient(async () => { throw new Error("network down"); });
    await expect(networkClient.fetchStandardPaymentLinkById("plink_test_001")).rejects.toMatchObject({ code: "NETWORK_ERROR", ambiguous: true });
  });

  it("rejects malformed provider payloads without treating them as executed", async () => {
    process.env.RAZORPAY_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_demo";
    process.env.RAZORPAY_KEY_SECRET = "secret-not-logged";
    const client = createRazorpayClient(async () => response({ id: "plink_missing_required_fields" }));

    await expect(client.createStandardPaymentLink({ amountPaise: 100, referenceId: "RR-malformed", caseId: "case", actionId: "action" }))
      .rejects.toMatchObject({ code: "MALFORMED_RESPONSE", ambiguous: false });
  });
});
