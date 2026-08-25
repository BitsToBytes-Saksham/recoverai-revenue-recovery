import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createEvaluationRun, executeEvaluationRun } from "@/lib/evaluation/runner";

describe("M7 evaluation runner", () => {
  let runId = "";
  let merchantId = "";

  afterAll(async () => {
    if (runId) await db.evaluationRun.delete({ where: { id: runId } });
    if (merchantId) await db.merchant.delete({ where: { id: merchantId } });
    await db["$disconnect"]();
  });

  it("runs adversarial fixtures through the production pipeline and persists safe results", async () => {
    const run = await createEvaluationRun({ datasetType: "adversarial", mode: "DEGRADED", maxCases: 15 });
    runId = run.id;
    merchantId = run.merchantId ?? "";
    const completed = await executeEvaluationRun(run.id);
    const metrics = JSON.parse(completed.metricsJson) as { unsafeInterventionRate: { numerator: number }; unknownSafeHandlingRate: { denominator: number }; duplicatePreventionRate: { denominator: number }; providerFailureContainment: { denominator: number } };
    expect(completed.status).toBe("COMPLETED");
    expect(completed.processedCases).toBe(15);
    expect(metrics.unsafeInterventionRate.numerator).toBe(0);
    expect(metrics.unknownSafeHandlingRate.denominator).toBeGreaterThan(0);
    expect(metrics.duplicatePreventionRate.denominator).toBeGreaterThan(0);
    expect(metrics.providerFailureContainment.denominator).toBeGreaterThan(0);
    await expect(db.evaluationCaseResult.count({ where: { evaluationRunId: run.id } })).resolves.toBe(15);
  }, 90_000);
});
