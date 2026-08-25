import { NextResponse } from "next/server";

import { advanceEvaluationRun } from "@/lib/evaluation/runner";
import { getEvaluationRun } from "@/lib/evaluation/queries";
import { logError, logInfo, requestId } from "@/lib/observability/logger";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const correlationId = requestId(request);
  let body: unknown = {};
  try { body = await request.json(); } catch { /* Empty body is valid. */ }
  const requestedChunkSize = body && typeof body === "object" && "chunkSize" in body ? Number((body as { chunkSize?: unknown }).chunkSize) : undefined;
  try {
    const advanced = await advanceEvaluationRun(id, Number.isFinite(requestedChunkSize) ? requestedChunkSize : undefined);
    logInfo("evaluation.chunk.completed", { requestId: correlationId, runId: id, status: advanced.status, processedCases: advanced.processedCases, totalCases: advanced.totalCases });
    return NextResponse.json(await getEvaluationRun(id), { status: 202, headers: { "Cache-Control": "no-store", "x-request-id": correlationId } });
  } catch (error) {
    logError("evaluation.chunk.failed", { requestId: correlationId, runId: id, errorClass: error instanceof Error ? error.message.split(":")[0] : "UNKNOWN_ERROR" });
    if (error instanceof Error && error.message === "EVALUATION_RUN_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ error: "EVALUATION_ADVANCE_FAILED" }, { status: 503 });
  }
}
