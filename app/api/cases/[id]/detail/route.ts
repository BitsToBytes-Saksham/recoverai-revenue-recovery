import { NextResponse } from "next/server";

import { getConsoleCaseDetail } from "@/lib/console/queries";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const seed = new URL(request.url).searchParams.get("seed")?.trim() || "m6-default";
  try {
    return NextResponse.json(await getConsoleCaseDetail(id, seed), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "RECOVERY_CASE_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ error: "CASE_DETAIL_UNAVAILABLE" }, { status: 503 });
  }
}
