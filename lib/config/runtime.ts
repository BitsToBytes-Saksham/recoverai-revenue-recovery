import { getAIProvider, getGeminiModel } from "@/lib/ai/provider";

function isEnabled(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

export function getRuntimeConfig() {
  const environment = process.env.NODE_ENV ?? "development";
  const razorpayMode = process.env.RAZORPAY_MODE?.trim().toLowerCase() || null;
  const razorpayKeyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
  const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
  const demoProviderCaseId = process.env.DEMO_PROVIDER_CASE_ID?.trim() || null;
  const requestedProviderExecution = isEnabled(process.env.DEMO_PROVIDER_EXECUTION_ENABLED, environment !== "production");
  const providerExecutionEnabled = requestedProviderExecution && (environment !== "production" || Boolean(demoProviderCaseId));
  const aiProvider = getAIProvider();

  return {
    environment,
    buildMode: process.env.VERCEL_ENV || environment,
    databaseConfigured: Boolean(process.env.DATABASE_URL?.trim()),
    aiProvider,
    aiModel: aiProvider === "gemini" ? getGeminiModel() : aiProvider === "openai" ? process.env.OPENAI_MODEL?.trim() || null : null,
    aiKeyConfigured: aiProvider !== "none",
    razorpayMode,
    razorpayKeyConfigured: Boolean(razorpayKeyId && razorpayKeySecret),
    razorpayTestKeyFormat: !razorpayKeyId || razorpayKeyId.startsWith("rzp_test_"),
    providerExecutionEnabled,
    demoProviderCaseIdConfigured: Boolean(demoProviderCaseId),
    demoProviderCaseId
  };
}

export function getReadiness(config = getRuntimeConfig()) {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!config.databaseConfigured) errors.push("DATABASE_URL_MISSING");
  if (!config.razorpayMode) warnings.push("RAZORPAY_MODE_MISSING");
  if (config.razorpayMode && config.razorpayMode !== "test") errors.push("RAZORPAY_MODE_MUST_BE_TEST");
  if (!config.razorpayTestKeyFormat) errors.push("RAZORPAY_KEY_ID_MUST_START_WITH_RZP_TEST");
  if (config.providerExecutionEnabled && !config.razorpayKeyConfigured) errors.push("RAZORPAY_TEST_CREDENTIALS_MISSING");
  if (!config.aiKeyConfigured) warnings.push("AI_PROVIDER_UNAVAILABLE_DEGRADED_MODE_ONLY");
  if (config.environment === "production" && config.providerExecutionEnabled && !config.demoProviderCaseIdConfigured) errors.push("DEMO_PROVIDER_CASE_ID_REQUIRED");
  return { ready: errors.length === 0, errors, warnings };
}

export function assertProviderExecutionAllowed(recoveryCaseId: string) {
  const config = getRuntimeConfig();
  if (!config.providerExecutionEnabled) throw new Error("PROVIDER_EXECUTION_DISABLED");
  if (config.demoProviderCaseId && config.demoProviderCaseId !== recoveryCaseId) throw new Error("PROVIDER_EXECUTION_CASE_NOT_ALLOWED");
  return config;
}
