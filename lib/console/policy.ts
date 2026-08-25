import { z } from "zod";

import { db } from "@/lib/db";

export const merchantPolicyUpdateSchema = z.object({
  autoActionThresholdPaise: z.number().int().min(0).max(100_000_000),
  contactLimit: z.number().int().min(0).max(20),
  highConfidenceThreshold: z.number().min(0).max(1),
  mediumConfidenceThreshold: z.number().min(0).max(1)
}).refine((value) => value.highConfidenceThreshold >= value.mediumConfidenceThreshold, {
  message: "High-confidence threshold must be at least the medium-confidence threshold.",
  path: ["highConfidenceThreshold"]
});

export type MerchantPolicyUpdate = z.infer<typeof merchantPolicyUpdateSchema>;

export async function getMerchantPolicy(merchantId = "demo-merchant") {
  const merchant = await db.merchant.findUnique({ where: { id: merchantId } });
  if (!merchant) throw new Error("MERCHANT_NOT_FOUND");
  return {
    id: merchant.id,
    name: merchant.name,
    autoActionThresholdPaise: merchant.autoActionThresholdPaise,
    contactLimit: merchant.contactLimit,
    highConfidenceThreshold: merchant.highConfidenceThreshold,
    mediumConfidenceThreshold: merchant.mediumConfidenceThreshold
  };
}

export async function updateMerchantPolicy(merchantId: string, input: unknown) {
  const parsed = merchantPolicyUpdateSchema.safeParse(input);
  if (!parsed.success) throw new Error("POLICY_INPUT_INVALID");

  const merchant = await db.merchant.update({ where: { id: merchantId }, data: parsed.data });
  return {
    id: merchant.id,
    name: merchant.name,
    autoActionThresholdPaise: merchant.autoActionThresholdPaise,
    contactLimit: merchant.contactLimit,
    highConfidenceThreshold: merchant.highConfidenceThreshold,
    mediumConfidenceThreshold: merchant.mediumConfidenceThreshold
  };
}
