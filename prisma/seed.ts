import { PrismaClient } from "@prisma/client";

import { normalizeRecoveryCase } from "@/lib/normalization/normalize-recovery-case";

const prisma = new PrismaClient();

const merchantId = "demo-merchant";

const cases = [
  {
    externalEventId: "m1-failed-upi-001",
    caseType: "FAILED_PAYMENT",
    amountPaise: 149900,
    paymentStatus: "FAILED",
    paymentMethod: "UPI",
    failureReasonRaw: "UPI request timed out",
    previousAttempts: 1,
    successfulPaymentCount: 5,
    remindersSent: 0
  },
  {
    externalEventId: "m1-checkout-002",
    caseType: "CHECKOUT_ABANDONMENT",
    amountPaise: 299900,
    paymentStatus: "UNPAID",
    checkoutVisits: 2,
    remindersSent: 0
  },
  {
    externalEventId: "m1-renewal-003",
    caseType: "SUBSCRIPTION_RENEWAL",
    amountPaise: 79900,
    paymentStatus: "FAILED",
    paymentMethod: "CARD",
    failureReasonRaw: "Insufficient balance",
    previousAttempts: 1,
    remindersSent: 0,
    subscriptionJson: JSON.stringify({ subscriptionId: "sub_demo_003", renewalAttempt: 1 })
  },
  {
    externalEventId: "m1-invoice-004",
    caseType: "OVERDUE_INVOICE",
    amountPaise: 4500000,
    paymentStatus: "UNPAID",
    invoiceJson: JSON.stringify({ invoiceId: "inv_demo_004", daysOverdue: 9 }),
    remindersSent: 1
  }
];

async function main() {
  await prisma.merchant.upsert({
    where: { id: merchantId },
    update: { name: "Demo Merchant", autoActionThresholdPaise: 500000, contactLimit: 3, highConfidenceThreshold: 0.8, mediumConfidenceThreshold: 0.55 },
    create: { id: merchantId, name: "Demo Merchant", autoActionThresholdPaise: 500000, contactLimit: 3, highConfidenceThreshold: 0.8, mediumConfidenceThreshold: 0.55 }
  });

  for (const item of cases) {
    const subscription = item.subscriptionJson ? JSON.parse(item.subscriptionJson) : undefined;
    const invoice = item.invoiceJson ? JSON.parse(item.invoiceJson) : undefined;
    const input = {
      ...item,
      subscription,
      invoice,
      merchantId,
      currency: "INR",
      disputeActive: false,
      alreadyPaid: false,
      createdAt: new Date().toISOString()
    };

    const caseData = {
      merchantId,
      externalEventId: item.externalEventId,
      caseType: item.caseType,
      amountPaise: item.amountPaise,
      currency: "INR",
      paymentStatus: item.paymentStatus,
      paymentMethod: item.paymentMethod,
      failureReasonRaw: item.failureReasonRaw,
      previousAttempts: item.previousAttempts,
      successfulPaymentCount: item.successfulPaymentCount,
      remindersSent: item.remindersSent,
      checkoutVisits: item.checkoutVisits,
      subscriptionJson: item.subscriptionJson,
      invoiceJson: item.invoiceJson,
      rawInputJson: JSON.stringify(input),
      inputState: "VALID",
      lifecycleStatus: "RECEIVED",
      failureCategory: null,
      normalizationSource: null,
      normalizationConfidence: null,
      normalizationEvidenceJson: null,
      normalizedAt: null,
      contextState: null,
      contextIssuesJson: null,
      contradictionFlagsJson: null,
      safetyFlagsJson: null,
      createdAt: new Date(input.createdAt)
    };

    const seededCase = await prisma.recoveryCase.upsert({
      where: { merchantId_externalEventId: { merchantId, externalEventId: item.externalEventId } },
      update: caseData,
      create: caseData
    });

    await prisma.auditEvent.deleteMany({ where: { recoveryCaseId: seededCase.id } });
    await prisma.auditEvent.create({
      data: {
        merchantId,
        recoveryCaseId: seededCase.id,
        eventType: "CASE_RECEIVED",
        actorType: "SYSTEM",
        message: "Seeded validated raw input persisted as a RecoveryCase",
        toState: "RECEIVED"
      }
    });
    await normalizeRecoveryCase(seededCase.id);
  }

  console.log(`Seeded ${cases.length} M1 recovery cases for ${merchantId}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
