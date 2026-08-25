import { NextResponse } from "next/server";

import { createEvaluationRun } from "@/lib/evaluation/runner";
import { DATASET_TYPES, EVALUATION_MODES, type DatasetType, type EvaluationMode } from "@/lib/evaluation/types";
import { getEvaluationIntegrity, getEvaluationRun, listEvaluationRuns } from "@/lib/evaluation/queries";

export async function GET() {
  return NextResponse.json({ runs: await listEvaluationRuns(), integrity: await getEvaluationIntegrity() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "INPUT_VALIDATION_ERROR" }, { status: 400 }); }
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const datasetType = String(input.datasetType ?? "");
  const mode = String(input.mode ?? "DEGRADED");
  if (!DATASET_TYPES.includes(datasetType as DatasetType) || !EVALUATION_MODES.includes(mode as EvaluationMode)) return NextResponse.json({ error: "INPUT_VALIDATION_ERROR" }, { status: 400 });
  const maxCases = input.maxCases === undefined ? undefined : Math.max(1, Math.min(500, Number(input.maxCases)));
  try {
    const run = await createEvaluationRun({ datasetType: datasetType as DatasetType, mode: mode as EvaluationMode, maxCases });
    return NextResponse.json({ run: (await getEvaluationRun(run.id)).run, resumable: true }, { status: 202 });
  } catch { return NextResponse.json({ error: "EVALUATION_START_FAILED" }, { status: 503 }); }
}
