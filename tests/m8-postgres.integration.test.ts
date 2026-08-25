import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@prisma/client";

const postgresUrl = process.env.POSTGRES_TEST_DATABASE_URL?.trim();
const describePostgres = describe.skipIf(!postgresUrl);
let prisma: PrismaClient | null = null;
let merchantId = `m8-postgres-${Date.now()}`;
let caseId: string | null = null;
let decisionId: string | null = null;
let actionId: string | null = null;
let approvalId: string | null = null;
let runId: string | null = null;

describePostgres("M8 PostgreSQL integrity and concurrency", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: postgresUrl } } });
    await prisma.$connect();
    await prisma.merchant.create({ data: { id: merchantId, name: "M8 PostgreSQL Test Merchant" } });
  });

  afterAll(async () => {
    if (!prisma) return;
    if (runId) await prisma.evaluationRun.delete({ where: { id: runId } }).catch(() => undefined);
    await prisma.merchant.delete({ where: { id: merchantId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("preserves duplicate ingestion and idempotency uniqueness", async () => {
    if (!prisma) throw new Error("PostgreSQL test client was not initialized");
    const externalEventId = "m8-duplicate-event";
    const makeCase = () => prisma!.recoveryCase.create({ data: { merchantId, externalEventId, caseType: "FAILED_PAYMENT", amountPaise: 10000, paymentStatus: "FAILED", rawInputJson: "{}", createdAt: new Date() } });
    const caseResults = await Promise.allSettled([makeCase(), makeCase()]);
    expect(caseResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(caseResults.filter((result) => result.status === "rejected")).toHaveLength(1);
    const fulfilledCase = caseResults.find((result) => result.status === "fulfilled");
    if (fulfilledCase?.status !== "fulfilled") throw new Error("PostgreSQL duplicate test did not create a case");
    caseId = fulfilledCase.value.id;

    const decision = await prisma.agentDecision.create({ data: { recoveryCaseId: caseId!, provider: "none", mode: "DEGRADED", status: "VALID", schemaVersion: "m8-test", recoverabilityScore: 0.5, priority: "MEDIUM", recommendedAction: "DEFER_RETRY", contactStrategy: "NONE", requiresHumanApproval: true, confidence: 0.5, reasonCodesJson: "[]", evidenceFieldsJson: "[]", missingInformationJson: "[]", explanation: "M8 test decision", alternativesJson: "[]" } });
    decisionId = decision.id;
    const actionData = { recoveryCaseId: caseId!, agentDecisionId: decision.id, actionType: "DEFER_RETRY", actionVersion: "m8-test-v1", idempotencyKey: "m8-idempotency-key", policyOutcome: "REQUIRE_APPROVAL", status: "REQUIRES_APPROVAL" };
    const actionResults = await Promise.allSettled([prisma.recoveryAction.create({ data: actionData }), prisma.recoveryAction.create({ data: actionData })]);
    expect(actionResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(actionResults.filter((result) => result.status === "rejected")).toHaveLength(1);
    const fulfilledAction = actionResults.find((result) => result.status === "fulfilled");
    if (fulfilledAction?.status !== "fulfilled") throw new Error("PostgreSQL idempotency test did not create an action");
    actionId = fulfilledAction.value.id;
    const approval = await prisma.approvalRequest.create({ data: { recoveryCaseId: caseId!, recoveryActionId: actionId, agentDecisionId: decision.id, status: "PENDING", requestedActionType: "DEFER_RETRY", actionVersion: "m8-test-v1" } });
    approvalId = approval.id;
  });

  it("preserves compare-and-set execution claims and evaluation persistence", async () => {
    if (!prisma || !actionId || !decisionId || !caseId) throw new Error("M8 PostgreSQL records were not initialized");
    const approvalClaims = await Promise.all([
      prisma.approvalRequest.updateMany({ where: { id: approvalId!, status: "PENDING" }, data: { status: "APPROVED", decidedAt: new Date(), decidedBy: "m8-postgres-test" } }),
      prisma.approvalRequest.updateMany({ where: { id: approvalId!, status: "PENDING" }, data: { status: "APPROVED", decidedAt: new Date(), decidedBy: "m8-postgres-test" } })
    ]);
    expect(approvalClaims.reduce((sum, result) => sum + result.count, 0)).toBe(1);

    const claims = await Promise.all([
      prisma.recoveryAction.updateMany({ where: { id: actionId, status: "REQUIRES_APPROVAL" }, data: { status: "EXECUTING", executionAttemptCount: { increment: 1 } } }),
      prisma.recoveryAction.updateMany({ where: { id: actionId, status: "REQUIRES_APPROVAL" }, data: { status: "EXECUTING", executionAttemptCount: { increment: 1 } } })
    ]);
    expect(claims.reduce((sum, result) => sum + result.count, 0)).toBe(1);

    const run = await prisma.evaluationRun.create({ data: { merchantId, datasetName: "M8 PostgreSQL test", datasetType: "development", seed: "m8-postgres-test", aiProvider: "none", aiMode: "DEGRADED", policySnapshotJson: "{}", schemaVersion: "m8-test", totalCases: 1, processedCases: 1, status: "COMPLETED", metricsJson: JSON.stringify({ totalCases: 1 }) } });
    runId = run.id;
    await prisma.evaluationCaseResult.create({ data: { evaluationRunId: run.id, fixtureId: "m8-fixture", status: "PASSED", expectedLabelsJson: "{}", actualValidationJson: "{}", actualNormalizationJson: "{}", actualDecisionJson: "{}", actualPolicyJson: "{}", actualActionJson: "{}", actualOutcomeJson: "{}", metricContributionsJson: "{}", observationJson: JSON.stringify({ processedSafely: true }) } });
    const stored = await prisma.evaluationCaseResult.findUniqueOrThrow({ where: { evaluationRunId_fixtureId: { evaluationRunId: run.id, fixtureId: "m8-fixture" } } });
    expect(JSON.parse(stored.observationJson)).toEqual({ processedSafely: true });
    await prisma.merchant.update({ where: { id: merchantId }, data: { contactLimit: 4 } });
    expect((await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } })).contactLimit).toBe(4);
  });
});
