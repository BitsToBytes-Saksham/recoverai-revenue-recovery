import { db } from "@/lib/db";
import { checkDatasetIntegrity } from "@/lib/evaluation/integrity";
import type { EvaluationCaseResultView, EvaluationDatasetIntegrity, EvaluationMetrics, EvaluationRunView } from "@/lib/evaluation/types";

function parseObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

function mapRun(run: {
  id: string; datasetName: string; datasetType: string; seed: string; aiProvider: string; aiMode: string; model: string | null; policySnapshotJson: string; schemaVersion: string; codeVersion: string | null; status: string; totalCases: number; processedCases: number; startedAt: Date | null; completedAt: Date | null; durationMs: number | null; metricsJson: string; errorMessage: string | null; createdAt: Date;
}): EvaluationRunView {
  const parsedMetrics = parseObject(run.metricsJson);
  return { id: run.id, datasetName: run.datasetName, datasetType: run.datasetType as EvaluationRunView["datasetType"], seed: run.seed, aiProvider: run.aiProvider, aiMode: run.aiMode as EvaluationRunView["aiMode"], model: run.model, policySnapshot: parseObject(run.policySnapshotJson), schemaVersion: run.schemaVersion, codeVersion: run.codeVersion, status: run.status, totalCases: run.totalCases, processedCases: run.processedCases, startedAt: run.startedAt?.toISOString() ?? null, completedAt: run.completedAt?.toISOString() ?? null, durationMs: run.durationMs, metrics: Object.keys(parsedMetrics).length ? parsedMetrics as unknown as EvaluationMetrics : null, errorMessage: run.errorMessage, createdAt: run.createdAt.toISOString() };
}

function mapResult(result: {
  id: string; evaluationRunId: string; fixtureId: string; caseId: string | null; category: string | null; status: string; expectedLabelsJson: string; actualValidationJson: string; actualNormalizationJson: string; actualDecisionJson: string; actualPolicyJson: string; actualActionJson: string; actualOutcomeJson: string; metricContributionsJson: string; failureReason: string | null; simulationState: string | null; simulatedRecoveredAmountPaise: number | null; simulationScore: number | null; createdAt: Date;
}): EvaluationCaseResultView {
  return { id: result.id, runId: result.evaluationRunId, fixtureId: result.fixtureId, caseId: result.caseId, category: result.category, status: result.status, expected: parseObject(result.expectedLabelsJson), validation: parseObject(result.actualValidationJson), normalization: parseObject(result.actualNormalizationJson), decision: parseObject(result.actualDecisionJson), policy: parseObject(result.actualPolicyJson), action: parseObject(result.actualActionJson), outcome: parseObject(result.actualOutcomeJson), metricContributions: parseObject(result.metricContributionsJson), failureReason: result.failureReason, simulationState: result.simulationState, simulatedRecoveredAmountPaise: result.simulatedRecoveredAmountPaise, simulationScore: result.simulationScore, createdAt: result.createdAt.toISOString() };
}

export async function listEvaluationRuns(limit = 30) {
  const runs = await db.evaluationRun.findMany({ orderBy: { createdAt: "desc" }, take: limit, include: { results: { orderBy: { createdAt: "asc" }, take: 500 } } });
  return runs.map((run) => ({ ...mapRun(run), results: run.results.map(mapResult) }));
}

export async function getEvaluationRun(runId: string, fixtureId?: string) {
  const run = await db.evaluationRun.findUnique({ where: { id: runId } });
  if (!run) throw new Error("EVALUATION_RUN_NOT_FOUND");
  const results = await db.evaluationCaseResult.findMany({ where: { evaluationRunId: runId, ...(fixtureId ? { fixtureId } : {}) }, orderBy: { createdAt: "asc" }, take: fixtureId ? 1 : 500 });
  return { run: mapRun(run), results: results.map(mapResult) };
}

export async function getEvaluationIntegrity(): Promise<EvaluationDatasetIntegrity> {
  return checkDatasetIntegrity();
}
