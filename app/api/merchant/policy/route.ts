import { NextResponse } from "next/server";

import { getMerchantPolicy, updateMerchantPolicy } from "@/lib/console/policy";

export async function GET(request: Request) {
  const merchantId = new URL(request.url).searchParams.get("merchantId") ?? "demo-merchant";
  try {
    return NextResponse.json(await getMerchantPolicy(merchantId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "MERCHANT_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ error: "POLICY_UNAVAILABLE" }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  const merchantId = new URL(request.url).searchParams.get("merchantId") ?? "demo-merchant";
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "POLICY_INPUT_INVALID" }, { status: 400 });
  }
  try {
    return NextResponse.json(await updateMerchantPolicy(merchantId, body));
  } catch (error) {
    if (error instanceof Error && error.message === "POLICY_INPUT_INVALID") return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof Error && error.message === "MERCHANT_NOT_FOUND") return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ error: "POLICY_UPDATE_FAILED" }, { status: 503 });
  }
}
