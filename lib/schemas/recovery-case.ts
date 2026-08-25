import { z } from "zod";

import { CASE_TYPES, FAILURE_CATEGORIES, PAYMENT_STATUSES } from "@/lib/domain/enums";

const nonNegativeInt = z.number().int().nonnegative();

const isoDate = z.string().datetime({ offset: true });

export const recoveryInputSchema = z
  .object({
    externalEventId: z.string().trim().min(1).max(120),
    merchantId: z.string().trim().min(1).max(120),
    caseType: z.enum(CASE_TYPES),
    amountPaise: z.number().int().positive(),
    currency: z.literal("INR").default("INR"),
    paymentStatus: z.enum(PAYMENT_STATUSES),
    failureCategory: z.enum(FAILURE_CATEGORIES).optional(),
    paymentMethod: z.string().trim().min(1).max(50).optional(),
    failureReasonRaw: z.string().trim().min(1).max(500).optional(),
    previousAttempts: nonNegativeInt.optional(),
    successfulPaymentCount: nonNegativeInt.optional(),
    remindersSent: nonNegativeInt.optional(),
    disputeActive: z.boolean().default(false),
    alreadyPaid: z.boolean().default(false),
    checkoutVisits: nonNegativeInt.optional(),
    subscription: z
      .object({
        subscriptionId: z.string().trim().min(1).max(120).optional(),
        renewalAttempt: nonNegativeInt.optional()
      })
      .optional(),
    invoice: z
      .object({
        invoiceId: z.string().trim().min(1).max(120).optional(),
        dueDate: isoDate.optional(),
        daysOverdue: nonNegativeInt.optional()
      })
      .optional(),
    promiseToPayDate: isoDate.optional(),
    riskFlags: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    createdAt: isoDate,
    metadata: z.record(z.unknown()).optional()
  })
  .passthrough();

export type RecoveryInput = z.infer<typeof recoveryInputSchema>;

export type ValidationIssue = {
  path: string;
  message: string;
};

export type RecoveryInputValidation =
  | { success: true; data: RecoveryInput; issues: [] }
  | { success: false; data: null; issues: ValidationIssue[] };

export function validateRecoveryInput(input: unknown): RecoveryInputValidation {
  const result = recoveryInputSchema.safeParse(input);

  if (result.success) {
    return { success: true, data: result.data, issues: [] };
  }

  return {
    success: false,
    data: null,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "input",
      message: issue.message
    }))
  };
}
