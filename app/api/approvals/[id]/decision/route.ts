import { NextResponse } from "next/server";

import { decideApprovalRequest } from "@/lib/approval/approval";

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

  if (!body || typeof body !== "object") return NextResponse.json({ error: "INPUT_VALIDATION_ERROR" }, { status: 400 });
  const input = body as Record<string, unknown>;
  if (!(["APPROVE", "MODIFY", "REJECT"] as string[]).includes(String(input.decision))) {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR", message: "decision must be APPROVE, MODIFY, or REJECT" }, { status: 400 });
  }

  try {
    return NextResponse.json(await decideApprovalRequest({
      approvalRequestId: id,
      decision: input.decision as "APPROVE" | "MODIFY" | "REJECT",
      decidedBy: typeof input.decidedBy === "string" ? input.decidedBy : undefined,
      reason: typeof input.reason === "string" ? input.reason : undefined,
      modifiedActionType: typeof input.modifiedActionType === "string" ? input.modifiedActionType : undefined
    }), { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (message === "APPROVAL_REQUEST_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
    if (message.startsWith("UNSUPPORTED")) return NextResponse.json({ error: message }, { status: 400 });
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
