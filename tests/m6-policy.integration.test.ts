import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getMerchantPolicy, updateMerchantPolicy } from "@/lib/console/policy";
import { db } from "@/lib/db";

const merchantId = `m6-policy-${Date.now()}`;

describe("M6 merchant policy persistence", () => {
  beforeAll(async () => {
    await db.merchant.create({ data: { id: merchantId, name: "M6 Policy Merchant" } });
  });

  afterAll(async () => {
    await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("persists valid policy updates for later reads", async () => {
    const updated = await updateMerchantPolicy(merchantId, {
      autoActionThresholdPaise: 750000,
      contactLimit: 2,
      highConfidenceThreshold: 0.85,
      mediumConfidenceThreshold: 0.6
    });
    expect(updated.autoActionThresholdPaise).toBe(750000);
    expect(await getMerchantPolicy(merchantId)).toMatchObject({
      contactLimit: 2,
      highConfidenceThreshold: 0.85,
      mediumConfidenceThreshold: 0.6
    });
  });

  it("rejects a medium threshold above the high threshold", async () => {
    await expect(updateMerchantPolicy(merchantId, {
      autoActionThresholdPaise: 500000,
      contactLimit: 3,
      highConfidenceThreshold: 0.5,
      mediumConfidenceThreshold: 0.6
    })).rejects.toThrow("POLICY_INPUT_INVALID");
  });
});
