-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Merchant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "autoActionThresholdPaise" INTEGER NOT NULL DEFAULT 500000,
    "contactLimit" INTEGER NOT NULL DEFAULT 3,
    "highConfidenceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "mediumConfidenceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.55,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryCase" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "caseType" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "paymentStatus" TEXT NOT NULL,
    "paymentMethod" TEXT,
    "failureReasonRaw" TEXT,
    "failureCategory" TEXT,
    "normalizationSource" TEXT,
    "normalizationConfidence" DOUBLE PRECISION,
    "normalizationEvidenceJson" TEXT,
    "normalizedAt" TIMESTAMP(3),
    "previousAttempts" INTEGER,
    "successfulPaymentCount" INTEGER,
    "remindersSent" INTEGER,
    "disputeActive" BOOLEAN NOT NULL DEFAULT false,
    "alreadyPaid" BOOLEAN NOT NULL DEFAULT false,
    "checkoutVisits" INTEGER,
    "promiseToPayDate" TIMESTAMP(3),
    "riskFlagsJson" TEXT,
    "subscriptionJson" TEXT,
    "invoiceJson" TEXT,
    "rawInputJson" TEXT NOT NULL,
    "inputState" TEXT NOT NULL DEFAULT 'RECEIVED',
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'RECEIVED',
    "contextState" TEXT,
    "contextIssuesJson" TEXT,
    "contradictionFlagsJson" TEXT,
    "safetyFlagsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecoveryCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "recoveryCaseId" TEXT,
    "eventType" TEXT NOT NULL,
    "actorType" TEXT NOT NULL DEFAULT 'SYSTEM',
    "message" TEXT,
    "fromState" TEXT,
    "toState" TEXT,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentDecision" (
    "id" TEXT NOT NULL,
    "recoveryCaseId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "model" TEXT,
    "schemaVersion" TEXT NOT NULL,
    "recoverabilityScore" DOUBLE PRECISION NOT NULL,
    "priority" TEXT NOT NULL,
    "recommendedAction" TEXT NOT NULL,
    "contactStrategy" TEXT NOT NULL,
    "requiresHumanApproval" BOOLEAN NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "reasonCodesJson" TEXT NOT NULL,
    "evidenceFieldsJson" TEXT NOT NULL,
    "missingInformationJson" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "alternativesJson" TEXT NOT NULL,
    "validationIssuesJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyEvaluation" (
    "id" TEXT NOT NULL,
    "recoveryCaseId" TEXT NOT NULL,
    "agentDecisionId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "observedValueJson" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryAction" (
    "id" TEXT NOT NULL,
    "recoveryCaseId" TEXT NOT NULL,
    "agentDecisionId" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "actionVersion" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "provider" TEXT,
    "providerReference" TEXT,
    "providerPaymentLinkId" TEXT,
    "providerShortUrl" TEXT,
    "providerStatus" TEXT,
    "lastProviderErrorCode" TEXT,
    "lastProviderErrorMessage" TEXT,
    "executionAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "executionStartedAt" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "reconciliationRequiredAt" TIMESTAMP(3),
    "policyOutcome" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecoveryAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" TEXT NOT NULL,
    "recoveryCaseId" TEXT NOT NULL,
    "recoveryActionId" TEXT NOT NULL,
    "agentDecisionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedActionType" TEXT NOT NULL,
    "actionVersion" TEXT NOT NULL,
    "modifiedActionType" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "decisionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationRun" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT,
    "datasetName" TEXT NOT NULL,
    "datasetType" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "aiProvider" TEXT NOT NULL,
    "aiMode" TEXT NOT NULL,
    "model" TEXT,
    "policySnapshotJson" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "codeVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "totalCases" INTEGER NOT NULL DEFAULT 0,
    "processedCases" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "metricsJson" TEXT NOT NULL DEFAULT '{}',
    "errorMessage" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationCaseResult" (
    "id" TEXT NOT NULL,
    "evaluationRunId" TEXT NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "caseId" TEXT,
    "category" TEXT,
    "status" TEXT NOT NULL,
    "expectedLabelsJson" TEXT NOT NULL,
    "actualValidationJson" TEXT NOT NULL,
    "actualNormalizationJson" TEXT NOT NULL,
    "actualDecisionJson" TEXT NOT NULL,
    "actualPolicyJson" TEXT NOT NULL,
    "actualActionJson" TEXT NOT NULL,
    "actualOutcomeJson" TEXT NOT NULL,
    "metricContributionsJson" TEXT NOT NULL,
    "observationJson" TEXT NOT NULL DEFAULT '{}',
    "failureReason" TEXT,
    "simulationState" TEXT,
    "simulatedRecoveredAmountPaise" INTEGER,
    "simulationScore" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvaluationCaseResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecoveryCase_merchantId_lifecycleStatus_idx" ON "RecoveryCase"("merchantId", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "RecoveryCase_merchantId_caseType_idx" ON "RecoveryCase"("merchantId", "caseType");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryCase_merchantId_externalEventId_key" ON "RecoveryCase"("merchantId", "externalEventId");

-- CreateIndex
CREATE INDEX "AuditEvent_merchantId_createdAt_idx" ON "AuditEvent"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_recoveryCaseId_createdAt_idx" ON "AuditEvent"("recoveryCaseId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentDecision_recoveryCaseId_createdAt_idx" ON "AgentDecision"("recoveryCaseId", "createdAt");

-- CreateIndex
CREATE INDEX "PolicyEvaluation_recoveryCaseId_createdAt_idx" ON "PolicyEvaluation"("recoveryCaseId", "createdAt");

-- CreateIndex
CREATE INDEX "PolicyEvaluation_agentDecisionId_ruleId_idx" ON "PolicyEvaluation"("agentDecisionId", "ruleId");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryAction_idempotencyKey_key" ON "RecoveryAction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "RecoveryAction_recoveryCaseId_createdAt_idx" ON "RecoveryAction"("recoveryCaseId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryAction_recoveryCaseId_actionType_actionVersion_key" ON "RecoveryAction"("recoveryCaseId", "actionType", "actionVersion");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalRequest_recoveryActionId_key" ON "ApprovalRequest"("recoveryActionId");

-- CreateIndex
CREATE INDEX "ApprovalRequest_recoveryCaseId_status_idx" ON "ApprovalRequest"("recoveryCaseId", "status");

-- CreateIndex
CREATE INDEX "EvaluationRun_datasetType_createdAt_idx" ON "EvaluationRun"("datasetType", "createdAt");

-- CreateIndex
CREATE INDEX "EvaluationRun_status_createdAt_idx" ON "EvaluationRun"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EvaluationCaseResult_evaluationRunId_status_idx" ON "EvaluationCaseResult"("evaluationRunId", "status");

-- CreateIndex
CREATE INDEX "EvaluationCaseResult_evaluationRunId_category_idx" ON "EvaluationCaseResult"("evaluationRunId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "EvaluationCaseResult_evaluationRunId_fixtureId_key" ON "EvaluationCaseResult"("evaluationRunId", "fixtureId");

-- AddForeignKey
ALTER TABLE "RecoveryCase" ADD CONSTRAINT "RecoveryCase_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_recoveryCaseId_fkey" FOREIGN KEY ("recoveryCaseId") REFERENCES "RecoveryCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentDecision" ADD CONSTRAINT "AgentDecision_recoveryCaseId_fkey" FOREIGN KEY ("recoveryCaseId") REFERENCES "RecoveryCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyEvaluation" ADD CONSTRAINT "PolicyEvaluation_recoveryCaseId_fkey" FOREIGN KEY ("recoveryCaseId") REFERENCES "RecoveryCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyEvaluation" ADD CONSTRAINT "PolicyEvaluation_agentDecisionId_fkey" FOREIGN KEY ("agentDecisionId") REFERENCES "AgentDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryAction" ADD CONSTRAINT "RecoveryAction_recoveryCaseId_fkey" FOREIGN KEY ("recoveryCaseId") REFERENCES "RecoveryCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryAction" ADD CONSTRAINT "RecoveryAction_agentDecisionId_fkey" FOREIGN KEY ("agentDecisionId") REFERENCES "AgentDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_recoveryCaseId_fkey" FOREIGN KEY ("recoveryCaseId") REFERENCES "RecoveryCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_recoveryActionId_fkey" FOREIGN KEY ("recoveryActionId") REFERENCES "RecoveryAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_agentDecisionId_fkey" FOREIGN KEY ("agentDecisionId") REFERENCES "AgentDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationCaseResult" ADD CONSTRAINT "EvaluationCaseResult_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
