import { NextResponse } from "next/server";

import { assertProviderExecutionAllowed } from "@/lib/config/runtime";
import { logError, logInfo, requestId } from "@/lib/observability/logger";
import { db } from "@/lib/db";
import { executeRecoveryAction } from "@/lib/providers/execute-payment-link";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const correlationId = requestId(request);
  try {
    const action = await db.recoveryAction.findUnique({ where: { id }, select: { recoveryCaseId: true } });
    if (!action) return NextResponse.json({ error: "RECOVERY_ACTION_NOT_FOUND" }, { status: 404, headers: { "x-request-id": correlationId } });
    assertProviderExecutionAllowed(action.recoveryCaseId);
    const result = await executeRecoveryAction(id);
    logInfo("provider.execution.completed", { requestId: correlationId, actionId: id, duplicate: result.duplicate, reconciled: result.reconciled, status: result.action.status });
    return NextResponse.json(result, { status: 201, headers: { "x-request-id": correlationId } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    logError("provider.execution.rejected", { requestId: correlationId, actionId: id, errorClass: message.split(":")[0] });
    if (message === "RECOVERY_ACTION_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
    if (message === "PROVIDER_EXECUTION_DISABLED" || message === "PROVIDER_EXECUTION_CASE_NOT_ALLOWED") return NextResponse.json({ error: message }, { status: 403, headers: { "x-request-id": correlationId } });
    if (message.startsWith("ACTION_") || message.startsWith("POLICY_") || message === "APPROVAL_NOT_CONSUMABLE" || message === "UNSUPPORTED_PROVIDER_ACTION") {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
