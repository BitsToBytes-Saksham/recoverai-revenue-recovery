import { NextResponse } from "next/server";

import { getEvaluationRun } from "@/lib/evaluation/queries";
import { buildEvaluationReport, buildEvaluationMarkdownReport } from "@/lib/evaluation/reports";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const format = new URL(request.url).searchParams.get("format") ?? "json";
  try {
    const data = await getEvaluationRun(id);
    if (format === "markdown") return new NextResponse(buildEvaluationMarkdownReport(data.run, data.results), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${id}.md"` } });
    return new NextResponse(JSON.stringify(buildEvaluationReport(data.run, data.results), null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${id}.json"` } });
  } catch (error) { if (error instanceof Error && error.message === "EVALUATION_RUN_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 }); return NextResponse.json({ error: "REPORT_UNAVAILABLE" }, { status: 503 }); }
}
