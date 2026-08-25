import { NextResponse } from "next/server";

import { requestOperatorRecoveryAction } from "@/lib/operator/request-action";
import { operatorActionRequestSchema } from "@/lib/schemas/operator-action";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR" }, { status: 400 });
  }

  const parsed = operatorActionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const result = await requestOperatorRecoveryAction({ caseId: id, ...parsed.data });
    return NextResponse.json({
      caseId: id,
      duplicate: result.duplicate,
      source: "OPERATOR",
      requestedAction: parsed.data.requestedAction,
      policy: result.policy,
      action: result.action,
      evaluations: result.evaluations
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (message === "RECOVERY_CASE_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
    if (message === "AGENT_DECISION_NOT_FOUND" || message === "OPERATOR_ACTION_NOT_REVIEWABLE") return NextResponse.json({ error: message }, { status: 409 });
    if (message === "OPERATOR_ACTION_INPUT_INVALID") return NextResponse.json({ error: "INPUT_VALIDATION_ERROR" }, { status: 400 });
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
