import { NextResponse } from "next/server";

import { decideAndPersistRecoveryCase } from "@/lib/agent/persist-decision";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const result = await decideAndPersistRecoveryCase(id);
    return NextResponse.json({
      caseId: id,
      provider: result.result.provider,
      mode: result.result.mode,
      status: result.result.status,
      model: result.result.model,
      decision: result.result.decision,
      validationIssues: result.result.validationIssues,
      decisionId: result.decision.id
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "RECOVERY_CASE_NOT_FOUND") {
      return NextResponse.json({ error: "RECOVERY_CASE_NOT_FOUND" }, { status: 404 });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
