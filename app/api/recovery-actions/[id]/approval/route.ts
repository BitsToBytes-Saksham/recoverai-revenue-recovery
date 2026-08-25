import { NextResponse } from "next/server";

import { createApprovalRequestForAction } from "@/lib/approval/approval";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    return NextResponse.json({ approvalRequest: await createApprovalRequestForAction(id) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (message === "RECOVERY_ACTION_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
    if (message === "APPROVAL_NOT_REQUIRED") return NextResponse.json({ error: message }, { status: 409 });
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
