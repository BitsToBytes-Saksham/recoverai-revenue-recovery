import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { isUniqueConstraintError } from "@/lib/ingestion/create-recovery-case";
import { ingestRecoveryCase } from "@/lib/normalization/normalize-recovery-case";
import { toRecoveryCaseView } from "@/lib/recovery-case/view";
import { validateRecoveryInput } from "@/lib/schemas/recovery-case";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const merchantId = url.searchParams.get("merchantId") ?? "demo-merchant";
  const requestedLimit = Number(url.searchParams.get("limit") ?? 100);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 100;
  const cases = await db.recoveryCase.findMany({ where: { merchantId }, orderBy: { createdAt: "desc" }, take: limit });

  return NextResponse.json({ cases: cases.map(toRecoveryCaseView), count: cases.length });
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR", issues: [{ path: "body", message: "Request body must be valid JSON" }] }, { status: 400 });
  }

  const validation = validateRecoveryInput(body);
  if (!validation.success) {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR", issues: validation.issues }, { status: 400 });
  }

  try {
    const recoveryCase = await ingestRecoveryCase(validation.data);
    return NextResponse.json({ case: toRecoveryCaseView(recoveryCase) }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "MERCHANT_NOT_FOUND") {
      return NextResponse.json({ error: "MERCHANT_NOT_FOUND" }, { status: 404 });
    }
    if (isUniqueConstraintError(error)) {
      return NextResponse.json({ error: "DUPLICATE_EVENT", message: "A case with this merchant and external event already exists" }, { status: 409 });
    }
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
