import { NextResponse } from "next/server";

import { getConsoleSnapshot } from "@/lib/console/queries";

export async function GET(request: Request) {
  const merchantId = new URL(request.url).searchParams.get("merchantId") ?? "demo-merchant";
  try {
    return NextResponse.json(await getConsoleSnapshot(merchantId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "MERCHANT_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ error: "CONSOLE_DATA_UNAVAILABLE" }, { status: 503 });
  }
}
