import { getAIProvider } from "@/lib/ai/provider";
import type { DecisionContext } from "@/lib/agent/decision-engine";
import { requestGeminiDecision } from "@/lib/agent/gemini-decision";
import { requestOpenAIDecision, type OpenAIDecisionResult } from "@/lib/agent/openai-decision";

export function requestDecision(context: DecisionContext): Promise<OpenAIDecisionResult> {
  const provider = getAIProvider();
  if (provider === "gemini") return requestGeminiDecision(context);
  if (provider === "openai") return requestOpenAIDecision(context);
  return Promise.resolve({ status: "UNAVAILABLE", issues: ["No configured AI provider"], model: "none", provider: "none" as const });
}
