import { NextResponse } from "next/server";

import { evaluatePolicyForCase } from "@/lib/policy/evaluate-case";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const result = await evaluatePolicyForCase(id);
    return NextResponse.json({
      caseId: id,
      duplicate: result.duplicate,
      policy: result.policy,
      action: result.action,
      evaluations: result.evaluations
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "RECOVERY_CASE_NOT_FOUND") {
      return NextResponse.json({ error: "RECOVERY_CASE_NOT_FOUND" }, { status: 404 });
    }
    if (error instanceof Error && error.message === "AGENT_DECISION_NOT_FOUND") {
      return NextResponse.json({ error: "AGENT_DECISION_NOT_FOUND" }, { status: 409 });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
