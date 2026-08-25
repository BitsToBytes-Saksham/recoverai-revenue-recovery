import { NextResponse } from "next/server";

import { reconcileRecoveryAction } from "@/lib/providers/execute-payment-link";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    return NextResponse.json(await reconcileRecoveryAction(id), { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (message === "RECOVERY_ACTION_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
