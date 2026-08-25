import { NextResponse } from "next/server";

import { getEvaluationRun } from "@/lib/evaluation/queries";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const fixtureId = new URL(request.url).searchParams.get("fixtureId") ?? undefined;
  try { return NextResponse.json(await getEvaluationRun(id, fixtureId), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { if (error instanceof Error && error.message === "EVALUATION_RUN_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 }); return NextResponse.json({ error: "EVALUATION_UNAVAILABLE" }, { status: 503 }); }
}
