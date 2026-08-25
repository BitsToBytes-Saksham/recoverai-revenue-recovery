import { afterEach, describe, expect, it, vi } from "vitest";

import { assertProviderExecutionAllowed, getReadiness, getRuntimeConfig } from "@/lib/config/runtime";
import { withGeminiTimeout } from "@/lib/ai/gemini-client";

const original = { ...process.env };

afterEach(() => {
  process.env = { ...original };
  vi.unstubAllEnvs();
});

describe("M8 runtime controls", () => {
  it("keeps local Test Mode execution available without enabling production execution", () => {
    vi.stubEnv("NODE_ENV", "development");
    process.env.DATABASE_URL = "file:./dev.db";
    process.env.RAZORPAY_MODE = "test";
    delete process.env.DEMO_PROVIDER_EXECUTION_ENABLED;
    delete process.env.DEMO_PROVIDER_CASE_ID;
    expect(getRuntimeConfig().providerExecutionEnabled).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(getRuntimeConfig().providerExecutionEnabled).toBe(false);
  });

  it("keeps production execution disabled without an explicit demo case allowlist", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.DATABASE_URL = "postgresql://placeholder";
    process.env.RAZORPAY_MODE = "test";
    process.env.DEMO_PROVIDER_EXECUTION_ENABLED = "true";
    delete process.env.DEMO_PROVIDER_CASE_ID;
    expect(getRuntimeConfig().providerExecutionEnabled).toBe(false);
    expect(getReadiness().ready).toBe(true);
  });

  it("allows only the configured production demo case", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.DATABASE_URL = "postgresql://placeholder";
    process.env.RAZORPAY_MODE = "test";
    process.env.DEMO_PROVIDER_EXECUTION_ENABLED = "true";
    process.env.DEMO_PROVIDER_CASE_ID = "demo-case";
    expect(() => assertProviderExecutionAllowed("demo-case")).not.toThrow();
    expect(() => assertProviderExecutionAllowed("other-case")).toThrow("PROVIDER_EXECUTION_CASE_NOT_ALLOWED");
  });

  it("keeps invalid Razorpay mode and live-key formats visible in readiness", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.DATABASE_URL = "postgresql://placeholder";
    process.env.RAZORPAY_MODE = "live";
    process.env.RAZORPAY_KEY_ID = "rzp_live_example";
    expect(getReadiness().errors).toEqual(expect.arrayContaining(["RAZORPAY_MODE_MUST_BE_TEST", "RAZORPAY_KEY_ID_MUST_START_WITH_RZP_TEST"]));
  });

  it("fails fast when a Gemini request exceeds its deployment deadline", async () => {
    await expect(withGeminiTimeout(new Promise<never>(() => undefined), 5)).rejects.toThrow("GEMINI_REQUEST_TIMEOUT");
  });
});
