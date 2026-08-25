import { NextResponse } from "next/server";

import { isUniqueConstraintError } from "@/lib/ingestion/create-recovery-case";
import { parseCsv } from "@/lib/ingestion/csv";
import { ingestRecoveryCase } from "@/lib/normalization/normalize-recovery-case";
import { toRecoveryCaseView } from "@/lib/recovery-case/view";
import { validateRecoveryInput } from "@/lib/schemas/recovery-case";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  let inputs: unknown[];

  try {
    if (contentType.includes("text/csv")) {
      inputs = parseCsv(await request.text());
    } else {
      const body: unknown = await request.json();
      inputs = Array.isArray(body) ? body : [body];
    }
  } catch (error) {
    return NextResponse.json({ error: "INPUT_VALIDATION_ERROR", message: error instanceof Error ? error.message : "Could not parse import" }, { status: 400 });
  }

  const accepted: unknown[] = [];
  const rejected: Array<{ index: number; issues: unknown }> = [];

  for (const [index, input] of inputs.entries()) {
    const validation = validateRecoveryInput(input);
    if (!validation.success) {
      rejected.push({ index, issues: validation.issues });
      continue;
    }

    try {
      accepted.push(toRecoveryCaseView(await ingestRecoveryCase(validation.data)));
    } catch (error) {
      rejected.push({
        index,
        issues: [{ path: "persistence", message: isUniqueConstraintError(error) ? "DUPLICATE_EVENT" : "Could not persist case" }]
      });
    }
  }

  return NextResponse.json({ accepted, rejected, counts: { accepted: accepted.length, rejected: rejected.length } }, { status: rejected.length > 0 && accepted.length === 0 ? 400 : 207 });
}
