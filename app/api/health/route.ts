import { NextResponse } from "next/server";

import { getRuntimeConfig, getReadiness } from "@/lib/config/runtime";
import { db } from "@/lib/db";

export async function GET() {
  const config = getRuntimeConfig();
  const readiness = getReadiness(config);
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({
      ok: readiness.ready,
      database: "connected",
      milestone: "M8",
      runtime: config.buildMode,
      aiProvider: config.aiProvider,
      aiModel: config.aiModel,
      aiKeyConfigured: config.aiKeyConfigured,
      razorpayMode: config.razorpayMode,
      razorpayKeyConfigured: config.razorpayKeyConfigured,
      providerExecutionEnabled: config.providerExecutionEnabled,
      readiness
    }, { status: readiness.ready ? 200 : 503 });
  } catch {
    return NextResponse.json({ ok: false, database: "unavailable", milestone: "M8", runtime: config.buildMode, aiProvider: config.aiProvider, aiModel: config.aiModel, readiness: { ready: false, errors: ["DATABASE_UNAVAILABLE", ...readiness.errors] } }, { status: 503 });
  }
}
