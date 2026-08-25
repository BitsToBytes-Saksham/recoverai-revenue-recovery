import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { advanceEvaluationRun, createEvaluationRun } from "@/lib/evaluation/runner";

describe("M8 resumable evaluation execution", () => {
  let runId: string | null = null;
  let merchantId: string | null = null;

  afterEach(async () => {
    if (runId) await db.evaluationRun.delete({ where: { id: runId } }).catch(() => undefined);
    if (merchantId) await db.merchant.delete({ where: { id: merchantId } }).catch(() => undefined);
    runId = null;
    merchantId = null;
  });

  it("persists bounded progress and resumes from stored case results", async () => {
    const created = await createEvaluationRun({ datasetType: "development", mode: "DEGRADED", maxCases: 4 });
    runId = created.id;
    merchantId = created.merchantId;

    const first = await advanceEvaluationRun(created.id, 2);
    expect(first.status).toBe("RUNNING");
    expect(first.processedCases).toBe(2);
    expect(await db.evaluationCaseResult.count({ where: { evaluationRunId: created.id } })).toBe(2);
    const stored = await db.evaluationCaseResult.findFirstOrThrow({ where: { evaluationRunId: created.id } });
    expect(JSON.parse(stored.observationJson)).toHaveProperty("processedSafely");

    const second = await advanceEvaluationRun(created.id, 2);
    expect(second.status).toBe("COMPLETED");
    expect(second.processedCases).toBe(4);
    expect(JSON.parse(second.metricsJson)).toHaveProperty("safeFallbackRate");
  }, 30_000);
});
