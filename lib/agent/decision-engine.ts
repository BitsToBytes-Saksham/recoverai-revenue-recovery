import type { AIProvider } from "@/lib/ai/provider";
import type { DecisionMode, DecisionStatus } from "@/lib/domain/enums";
import { createDegradedDecision } from "@/lib/agent/degraded-decision";
import { requestDecision } from "@/lib/agent/request-decision";
import type { OpenAIDecisionResult } from "@/lib/agent/openai-decision";
import type { AgentDecision } from "@/lib/schemas/agent-decision";

export type DecisionContext = {
  caseType: string;
  amountPaise: number;
  paymentStatus: string;
  failureCategory: string | null;
  normalizationConfidence: number | null;
  contextState: string | null;
  contextIssues: string[];
  contradictionFlags: string[];
  safetyFlags: string[];
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  checkoutVisits: number | null;
};

export type DecisionEngineResult = {
  provider: AIProvider;
  mode: DecisionMode;
  status: DecisionStatus;
  model: string;
  decision: AgentDecision;
  validationIssues: string[];
};

export type DecisionProvider = (context: DecisionContext) => Promise<OpenAIDecisionResult>;

export async function decideRecoveryCase(context: DecisionContext, provider: DecisionProvider = requestDecision): Promise<DecisionEngineResult> {
  const requiresConservativeFallback =
    context.contextState !== "READY_FOR_ANALYSIS" ||
    !context.failureCategory ||
    ["UNKNOWN_FAILURE", "UNSUPPORTED_CASE", "ALREADY_PAID", "DISPUTE"].includes(context.failureCategory) ||
    context.contradictionFlags.length > 0 ||
    context.safetyFlags.length > 0;

  if (requiresConservativeFallback) {
    return {
      mode: "DEGRADED",
      provider: "none",
      status: "FALLBACK",
      model: "deterministic-degraded",
      decision: createDegradedDecision(context),
      validationIssues: ["Context is not READY_FOR_ANALYSIS"]
    };
  }

  const ai = await provider(context);
  if (ai.status === "VALID") {
    const provider = ai.provider === "gemini" ? "gemini" : ai.provider === "openai" ? "openai" : "none";
    return { provider, mode: provider === "gemini" ? "GEMINI" : provider === "openai" ? "OPENAI" : "DEGRADED", status: "VALID", model: ai.model, decision: ai.decision, validationIssues: [] };
  }

  const unavailable = ai.status === "UNAVAILABLE";
  return {
    mode: "DEGRADED",
    provider: ai.provider === "gemini" ? "gemini" : ai.provider === "openai" ? "openai" : "none",
    status: "FALLBACK",
    model: unavailable ? "deterministic-degraded" : ai.model,
    decision: createDegradedDecision(context, !unavailable),
    validationIssues: ai.issues
  };
}
