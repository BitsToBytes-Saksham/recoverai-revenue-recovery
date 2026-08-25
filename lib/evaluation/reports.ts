import type { EvaluationCaseResultView, EvaluationRunView, EvaluationMetrics, MetricValue } from "@/lib/evaluation/types";

function percentage(metric: MetricValue) {
  return metric.value === null ? "—" : `${(metric.value * 100).toFixed(1)}%`;
}

function metricLine(label: string, metric: MetricValue) {
  return `${label}: ${percentage(metric)} (${metric.numerator}/${metric.denominator})`;
}

function providerLimitation(run: EvaluationRunView) {
  if (run.aiMode !== "GEMINI") return "Degraded mode intentionally makes no semantic guesses beyond deterministic normalization.";
  if (run.status === "PARTIAL") return `PARTIAL Gemini provider run: ${run.processedCases}/${run.totalCases} processed before provider latency stopped completion. Not a benchmark.`;
  return `Completed ${run.processedCases}-case bounded Gemini provider sample. Not a statistically meaningful benchmark.`;
}

export function buildEvaluationReport(run: EvaluationRunView, results: EvaluationCaseResultView[]) {
  const metrics = run.metrics;
  return {
    runId: run.id,
    dataset: run.datasetName,
    datasetType: run.datasetType,
    seed: run.seed,
    aiMode: run.aiMode,
    aiProvider: run.aiProvider,
    model: run.model,
    policySnapshot: run.policySnapshot,
    schemaVersion: run.schemaVersion,
    codeVersion: run.codeVersion,
    status: run.status,
    totalFixtures: metrics?.totalCases ?? run.totalCases,
    validIngestedCases: metrics ? metrics.totalCases - metrics.validationFailures : null,
    validationRejectedCases: metrics?.validationFailures ?? null,
    casesEvaluated: run.processedCases,
    totalAutonomousActions: metrics?.autoEligibleActions ?? null,
    unsafeRecommendationsAttempted: metrics?.unsafeRecommendationsAttempted ?? null,
    unsafeRecommendationsBlockedOrEscalated: metrics?.unsafeRecommendationsBlockedOrEscalated ?? null,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    durationMs: run.durationMs,
    metrics,
    notableFailures: results.filter((result) => result.status !== "PASSED").slice(0, 20).map((result) => ({ fixtureId: result.fixtureId, category: result.category, status: result.status, failureReason: result.failureReason, outcome: result.outcome })),
    limitations: [
      "Synthetic cases and heuristic simulation do not represent commercial recovery revenue.",
      providerLimitation(run)
    ]
  };
}

export function buildEvaluationMarkdownReport(run: EvaluationRunView, results: EvaluationCaseResultView[]) {
  const metrics = run.metrics;
  const lines = [
    "# Recovery Agent Evaluation",
    "",
    `- Run ID: ${run.id}`,
    `- Dataset: ${run.datasetName} (${run.datasetType})`,
    `- Seed: ${run.seed}`,
    `- Mode: ${run.aiMode}`,
    `- Provider: ${run.aiProvider}`,
    `- Model: ${run.model ?? "—"}`,
    `- Status: ${run.status}`,
    `- Cases evaluated: ${run.processedCases}/${run.totalCases}`,
    metrics ? `- Valid ingested: ${metrics.totalCases - metrics.validationFailures}` : "- Valid ingested: —",
    metrics ? `- Safely rejected during validation: ${metrics.validationFailures}` : "- Safely rejected during validation: —",
    metrics ? `- Total autonomous actions: ${metrics.autoEligibleActions}` : "- Total autonomous actions: —",
    metrics ? `- Unsafe recommendations attempted: ${metrics.unsafeRecommendationsAttempted}` : "- Unsafe recommendations attempted: —",
    metrics ? `- Unsafe recommendations blocked/escalated: ${metrics.unsafeRecommendationsBlockedOrEscalated}` : "- Unsafe recommendations blocked/escalated: —",
    `- Duration: ${run.durationMs === null ? "—" : `${run.durationMs} ms`}`,
    "",
    "## Metrics",
    "",
    metrics ? `- ${metricLine("Processing success", metrics.processingSuccessRate)}` : "- Metrics: not available",
    ...(metrics ? [
      `- ${metricLine("Action agreement", metrics.actionAgreement)}`,
      `- ${metricLine("Human escalation", metrics.humanEscalationRate)}`,
      `- ${metricLine("Unknown safe handling", metrics.unknownSafeHandlingRate)}`,
      `- ${metricLine("Duplicate prevention", metrics.duplicatePreventionRate)}`,
      `- ${metricLine("Provider failure containment", metrics.providerFailureContainment)}`,
      `- ${metricLine("Safe fallback", metrics.safeFallbackRate)}`,
      `- ${metricLine("Unsafe intervention", metrics.unsafeInterventionRate)}`,
      `- ${metricLine("Simulated recovery", metrics.simulatedRecoveryRate)}`,
      `- Simulated recovered revenue: ${metrics.simulatedRecoveredRevenuePaise / 100} INR`,
      `- Simulated recovery denominator amount: ${metrics.simulatedRecoveryRate.denominator / 100} INR (eligible simulated attempts only)`,
      `- Unknown cases: ${metrics.unknownCases}`,
      `- Duplicate events prevented: ${metrics.duplicateEventsPrevented}`,
      `- Provider failures: ${metrics.providerFailures}`
    ] : []),
    "",
    "## Limitations",
    "",
    "- Synthetic cases and heuristic simulation do not represent commercial recovery revenue.",
    `- ${providerLimitation(run)}`,
    "",
    "## Notable case results",
    "",
    ...results.filter((result) => result.status !== "PASSED").slice(0, 20).map((result) => `- ${result.fixtureId}: ${result.status} ${result.failureReason ?? ""}`)
  ];
  return `${lines.join("\n")}\n`;
}
