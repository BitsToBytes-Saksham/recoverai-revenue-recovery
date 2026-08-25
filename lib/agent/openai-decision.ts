import { zodTextFormat } from "openai/helpers/zod";

import { getOpenAIClient, getOpenAIModel } from "@/lib/ai/openai-client";
import { agentDecisionSchema, type AgentDecision } from "@/lib/schemas/agent-decision";
import type { DecisionContext } from "@/lib/agent/decision-engine";

export type OpenAIDecisionResult =
  | { status: "VALID"; decision: AgentDecision; model: string; provider?: "openai" | "gemini" | "none" }
  | { status: "UNAVAILABLE" | "INVALID" | "ERROR"; issues: string[]; model: string; provider?: "openai" | "gemini" | "none" };

export async function requestOpenAIDecision(context: DecisionContext): Promise<OpenAIDecisionResult> {
  const client = getOpenAIClient();
  const model = getOpenAIModel();

  if (!client) {
    return { status: "UNAVAILABLE", issues: ["OPENAI_API_KEY is unavailable"], model, provider: "openai" };
  }

  try {
    const response = await client.responses.parse({
      model,
      input: [
        {
          role: "system",
          content: "You are a bounded revenue-recovery decision analyst. Recommend one supported next step from the supplied enum only. Do not execute actions, call tools, invent policies, override safety flags, or create new action types. Your output is a recommendation for a later deterministic policy engine, not authorization. Use only the canonical normalized context provided."
        },
        {
          role: "user",
          content: JSON.stringify({
            caseType: context.caseType,
            amountPaise: context.amountPaise,
            paymentStatus: context.paymentStatus,
            failureCategory: context.failureCategory,
            normalizationConfidence: context.normalizationConfidence,
            contextState: context.contextState,
            contextIssues: context.contextIssues,
            contradictionFlags: context.contradictionFlags,
            safetyFlags: context.safetyFlags,
            previousAttempts: context.previousAttempts,
            successfulPaymentCount: context.successfulPaymentCount,
            remindersSent: context.remindersSent,
            checkoutVisits: context.checkoutVisits,
            allowedActions: ["CREATE_PAYMENT_LINK", "DEFER_RETRY", "SIMULATE_REMINDER", "HUMAN_REVIEW", "SUPPRESS", "NO_ACTION"],
            allowedContactStrategies: ["NONE", "REMIND_ONCE", "DEFERRED_REMINDER"]
          })
        }
      ],
      text: { format: zodTextFormat(agentDecisionSchema, "recovery_decision") }
    });

    const parsed = agentDecisionSchema.safeParse(response.output_parsed);
    if (!parsed.success) {
      return { status: "INVALID", issues: ["OpenAI decision output failed local schema validation"], model, provider: "openai" };
    }

    return { status: "VALID", decision: parsed.data, model, provider: "openai" };
  } catch {
    return { status: "ERROR", issues: ["OpenAI decision request failed"], model, provider: "openai" };
  }
}
